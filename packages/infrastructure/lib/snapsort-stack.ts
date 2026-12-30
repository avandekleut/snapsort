import * as cdk from 'aws-cdk-lib';
import type * as acm from 'aws-cdk-lib/aws-certificatemanager';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as route53 from 'aws-cdk-lib/aws-route53';
import * as targets from 'aws-cdk-lib/aws-route53-targets';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as ses from 'aws-cdk-lib/aws-ses';
import type { Construct } from 'constructs';
import { hostedZone, type Domain } from './certificate-stack';

/**
 * The whole site: one CloudFront in front of the S3 site (default), the image
 * bucket (/img/*) and the API Lambda (/api/*), so the browser sees one origin.
 *
 * With a `domain`, the site is also served there, and mail can be sent from it.
 *
 * Nothing here looks anything up in an account, so it synthesises offline.
 * Secrets and addresses are CloudFormation parameters (see below).
 */
export class SnapsortStack extends cdk.Stack {
  constructor(
    scope: Construct,
    id: string,
    props: cdk.StackProps & {
      codeDir: string;
      domain?: Domain & { certificate: acm.ICertificate };
    },
  ) {
    super(scope, id, props);
    const { domain } = props;

    // ---- Parameters ----
    const appUrl = new cdk.CfnParameter(this, 'AppUrl', {
      type: 'String',
      description:
        'Public https origin of the site, e.g. https://snapsort.example.com. After the first deploy, use the DistributionDomain output (https://<it>) or your own domain.',
      allowedPattern: '^https://[^/]+$',
    });
    const extraOrigin = new cdk.CfnParameter(this, 'ExtraOrigin', {
      type: 'String',
      description:
        'A second https origin that may also make changes and upload: the CloudFront address once AppUrl is your own domain. Otherwise the same as AppUrl.',
      allowedPattern: '^https://[^/]+$',
    });
    const sessionSecret = new cdk.CfnParameter(this, 'SessionSecret', {
      type: 'String',
      noEcho: true,
      minLength: 32,
      description:
        'Signs session cookies. 32+ random characters. Changing it signs everyone out.',
    });
    const originSecret = new cdk.CfnParameter(this, 'OriginSecret', {
      type: 'String',
      noEcho: true,
      minLength: 32,
      description:
        'Shared between CloudFront and the Lambda: requests without it are refused, so the Function URL is not usable directly.',
    });
    const mailFrom = new cdk.CfnParameter(this, 'MailFrom', {
      type: 'String',
      description:
        'From address for magic links, e.g. "snapsort <hello@example.com>". Its domain or address must be a verified SES identity.',
    });
    const sesIdentityArn = new cdk.CfnParameter(this, 'SesIdentityArn', {
      type: 'String',
      default: 'arn:aws:ses:*:*:identity/*',
      description:
        'The SES identity the Lambda may send from. Narrow it to your identity.',
    });

    // ---- Storage ----
    const siteBucket = new s3.Bucket(this, 'SiteBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    const imageBucket = new s3.Bucket(this, 'ImageBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
      lifecycleRules: [
        // Uploads nobody attached to an item are deleted after a day.
        { id: 'expire-tmp', prefix: 'tmp/', expiration: cdk.Duration.days(1) },
        {
          id: 'abort-multipart',
          abortIncompleteMultipartUploadAfter: cdk.Duration.days(1),
        },
      ],
      cors: [
        {
          // Browsers POST uploads straight to the bucket with a presigned POST.
          allowedMethods: [s3.HttpMethods.POST],
          allowedOrigins: [appUrl.valueAsString, extraOrigin.valueAsString],
          allowedHeaders: ['*'],
          maxAge: 3000,
        },
      ],
    });

    // Keys match backend/src/db/table.ts (a test checks they do).
    const table = new dynamodb.TableV2(this, 'Table', {
      partitionKey: { name: 'PK', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'SK', type: dynamodb.AttributeType.STRING },
      billing: dynamodb.Billing.onDemand(),
      timeToLiveAttribute: 'ttl',
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      removalPolicy: cdk.RemovalPolicy.RETAIN,
      globalSecondaryIndexes: [
        {
          indexName: 'GSI1',
          partitionKey: { name: 'GSI1PK', type: dynamodb.AttributeType.STRING },
          sortKey: { name: 'GSI1SK', type: dynamodb.AttributeType.STRING },
        },
      ],
    });

    // ---- API ----
    const api = new lambda.Function(this, 'Api', {
      code: lambda.Code.fromAsset(props.codeDir),
      handler: 'index.handler',
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 512,
      timeout: cdk.Duration.seconds(15),
      environment: {
        NODE_OPTIONS: '--enable-source-maps',
        APP_URL: appUrl.valueAsString,
        ALLOWED_ORIGINS: extraOrigin.valueAsString,
        SESSION_SECRET: sessionSecret.valueAsString,
        ORIGIN_SECRET: originSecret.valueAsString,
        TABLE_NAME: table.tableName,
        IMAGE_BUCKET: imageBucket.bucketName,
        MAIL_TRANSPORT: 'ses',
        MAIL_FROM: mailFrom.valueAsString,
        S3_FORCE_PATH_STYLE: 'false',
      },
    });
    table.grantReadWriteData(api);
    imageBucket.grantReadWrite(api);
    api.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['ses:SendEmail'],
        resources: [sesIdentityArn.valueAsString],
      }),
    );
    // Open URL, protected by the secret header CloudFront adds (checked in the app).
    const apiUrl = api.addFunctionUrl({
      authType: lambda.FunctionUrlAuthType.NONE,
    });

    // ---- CloudFront ----
    // Every behaviour's viewer-request function (there can be only one each)
    // starts by sending www to the apex.
    const viewerRequest = (name: string, body: string) =>
      new cloudfront.Function(this, name, {
        runtime: cloudfront.FunctionRuntime.JS_2_0,
        code: cloudfront.FunctionCode.fromInline(`function handler(event) {
  var request = event.request;
${domain ? wwwRedirect(domain.name) : ''}${body}  return request;
}`),
      });

    // Single-page app: paths without a file extension get index.html. A
    // function does it for the site behaviour only, so API 404s stay 404s.
    const spaFallback = viewerRequest(
      'SpaFallback',
      `  var last = request.uri.split('/').pop();
  if (last.indexOf('.') === -1) request.uri = '/index.html';
`,
    );

    // The API limits guessing of invite codes per IP address: pass it on in a
    // header of our own, overwriting whatever the client sent under that name.
    const viewerIp = viewerRequest(
      'ViewerIp',
      `  request.headers['x-viewer-ip'] = { value: event.viewer.ip };
`,
    );

    const imageFunctions = domain
      ? [
          {
            function: viewerRequest('WwwRedirect', ''),
            eventType: cloudfront.FunctionEventType.VIEWER_REQUEST,
          },
        ]
      : [];

    const imageHeaders = new cloudfront.ResponseHeadersPolicy(
      this,
      'ImageHeaders',
      {
        securityHeadersBehavior: {
          contentTypeOptions: { override: true },
        },
      },
    );

    const distribution = new cloudfront.Distribution(this, 'Distribution', {
      defaultRootObject: 'index.html',
      ...(domain
        ? {
            domainNames: [domain.name, `www.${domain.name}`],
            certificate: domain.certificate,
          }
        : {}),
      httpVersion: cloudfront.HttpVersion.HTTP2_AND_3,
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(siteBucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
        responseHeadersPolicy:
          cloudfront.ResponseHeadersPolicy.SECURITY_HEADERS,
        functionAssociations: [
          {
            function: spaFallback,
            eventType: cloudfront.FunctionEventType.VIEWER_REQUEST,
          },
        ],
      },
      additionalBehaviors: {
        '/api/*': {
          origin: new origins.FunctionUrlOrigin(apiUrl, {
            customHeaders: { 'x-origin-verify': originSecret.valueAsString },
          }),
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.HTTPS_ONLY,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
          // Cookies, query string and the Origin header, but not Host (the Function URL needs its own).
          originRequestPolicy:
            cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
          functionAssociations: [
            {
              function: viewerIp,
              eventType: cloudfront.FunctionEventType.VIEWER_REQUEST,
            },
          ],
        },
        '/img/*': {
          origin: origins.S3BucketOrigin.withOriginAccessControl(imageBucket),
          viewerProtocolPolicy:
            cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          // Image keys never change, and the objects carry their own year-long Cache-Control.
          cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
          responseHeadersPolicy: imageHeaders,
          functionAssociations: imageFunctions,
        },
      },
    });

    // ---- Domain: addresses and mail ----
    if (domain) {
      const zone = hostedZone(this, domain);
      const target = route53.RecordTarget.fromAlias(
        new targets.CloudFrontTarget(distribution),
      );
      for (const [name, recordName] of [
        ['Apex', domain.name],
        ['Www', `www.${domain.name}`],
      ] as const) {
        new route53.ARecord(this, `${name}A`, { zone, recordName, target });
        new route53.AaaaRecord(this, `${name}Aaaa`, {
          zone,
          recordName,
          target,
        });
      }
      // Also writes the Easy DKIM CNAMEs and the MAIL FROM MX and SPF records.
      new ses.EmailIdentity(this, 'MailIdentity', {
        identity: ses.Identity.publicHostedZone(zone),
        mailFromDomain: `mail.${domain.name}`,
      });
      new route53.TxtRecord(this, 'Dmarc', {
        zone,
        recordName: `_dmarc.${domain.name}`,
        values: ['v=DMARC1; p=none'],
      });
    }

    new cdk.CfnOutput(this, 'DistributionDomain', {
      value: distribution.distributionDomainName,
    });
    new cdk.CfnOutput(this, 'SiteBucketName', { value: siteBucket.bucketName });
    new cdk.CfnOutput(this, 'ImageBucketName', {
      value: imageBucket.bucketName,
    });
    new cdk.CfnOutput(this, 'TableName', { value: table.tableName });
  }
}

/** CloudFront Function code: a permanent redirect from www.<domain> to <domain>. */
function wwwRedirect(domain: string) {
  return `  var host = request.headers.host;
  if (host && host.value === 'www.${domain}') {
    var query = [];
    for (var key in request.querystring) {
      var entry = request.querystring[key];
      var values = entry.multiValue || [entry];
      for (var i = 0; i < values.length; i++) query.push(key + '=' + values[i].value);
    }
    var location = 'https://${domain}' + request.uri + (query.length ? '?' + query.join('&') : '');
    return {
      statusCode: 301,
      statusDescription: 'Moved Permanently',
      headers: { location: { value: location } },
    };
  }
`;
}
