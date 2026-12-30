import * as cdk from 'aws-cdk-lib';
import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import * as route53 from 'aws-cdk-lib/aws-route53';
import type { Construct } from 'constructs';

export interface Domain {
  /** The apex, such as example.com. www.<name> redirects to it. */
  name: string;
  /** Its existing Route 53 hosted zone (made with the registration). */
  hostedZoneId: string;
}

export function hostedZone(scope: Construct, domain: Domain) {
  return route53.PublicHostedZone.fromPublicHostedZoneAttributes(
    scope,
    'Zone',
    {
      hostedZoneId: domain.hostedZoneId,
      zoneName: domain.name,
    },
  );
}

/** CloudFront only takes certificates from us-east-1, so it has its own stack. */
export class CertificateStack extends cdk.Stack {
  readonly certificate: acm.ICertificate;

  constructor(
    scope: Construct,
    id: string,
    props: cdk.StackProps & { domain: Domain },
  ) {
    super(scope, id, props);
    this.certificate = new acm.Certificate(this, 'Certificate', {
      domainName: props.domain.name,
      subjectAlternativeNames: [`www.${props.domain.name}`],
      validation: acm.CertificateValidation.fromDns(
        hostedZone(this, props.domain),
      ),
    });
  }
}
