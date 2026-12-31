import {
  CopyObjectCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  S3Client,
} from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import {
  IMAGE_CONTENT_TYPES,
  LIMITS,
  type ImageContentType,
  type ImageSize,
} from 'shared';
import { ApiError } from './errors';
import { newId } from './ids';
import type { Config } from './config';

const SIZES: ImageSize[] = ['full', 'thumb'];
const UPLOAD_SECONDS = 300;

/** The bytes each allowed type must start with, whatever a file claims to be. */
const LOOKS_LIKE: Record<ImageContentType, (bytes: Buffer) => boolean> = {
  'image/webp': (b) =>
    b.toString('latin1', 0, 4) === 'RIFF' &&
    b.toString('latin1', 8, 12) === 'WEBP',
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
};

const isImageType = (type: string | undefined): type is ImageContentType =>
  (IMAGE_CONTENT_TYPES as readonly string[]).includes(type ?? '');

const tmpKey = (listId: string, uploadId: string, size: ImageSize) =>
  `tmp/${listId}/${uploadId}/${size}`;
const imageKey = (listId: string, key: string, size: ImageSize) =>
  `img/lists/${listId}/${key}/${size}`;

export interface Storage {
  presignUpload(
    listId: string,
    contentType: ImageContentType,
  ): Promise<{
    uploadId: string;
    full: { url: string; fields: Record<string, string> };
    thumb: { url: string; fields: Record<string, string> };
    maxBytes: number;
    expiresInSeconds: number;
  }>;
  /** Checks an upload and moves it under the list's image folder. Returns the new image key. */
  promote(listId: string, uploadId: string): Promise<string>;
  deleteImage(listId: string, key: string): Promise<void>;
  deleteListImages(listId: string): Promise<void>;
  /** For serving images locally. */
  read(key: string): Promise<{
    body: ReadableStream;
    contentType: string | undefined;
    length: number | undefined;
  } | null>;
}

export function createStorage(config: Config): Storage {
  // Credentials come from the usual AWS_* variables (MinIO's keys locally).
  const base = {
    region: config.AWS_REGION,
    forcePathStyle: config.S3_FORCE_PATH_STYLE,
  };
  const s3 = new S3Client({
    ...base,
    ...(config.S3_ENDPOINT ? { endpoint: config.S3_ENDPOINT } : {}),
  });
  // Presigned POSTs carry the address the browser will use.
  const publicEndpoint = config.S3_PUBLIC_ENDPOINT ?? config.S3_ENDPOINT;
  const presigner = new S3Client({
    ...base,
    ...(publicEndpoint ? { endpoint: publicEndpoint } : {}),
  });
  const Bucket = config.IMAGE_BUCKET;

  async function head(key: string) {
    try {
      return await s3.send(new HeadObjectCommand({ Bucket, Key: key }));
    } catch (error) {
      if ((error as { name?: string }).name === 'NotFound') return null;
      if (
        (error as { $metadata?: { httpStatusCode?: number } }).$metadata
          ?.httpStatusCode === 404
      )
        return null;
      throw error;
    }
  }

  async function deletePrefix(prefix: string) {
    let token: string | undefined;
    do {
      const page = await s3.send(
        new ListObjectsV2Command({
          Bucket,
          Prefix: prefix,
          ContinuationToken: token,
        }),
      );
      const objects = (page.Contents ?? []).map((o) => ({ Key: o.Key! }));
      if (objects.length) {
        await s3.send(
          new DeleteObjectsCommand({ Bucket, Delete: { Objects: objects } }),
        );
      }
      token = page.NextContinuationToken;
    } while (token);
  }

  return {
    async presignUpload(listId, contentType) {
      const uploadId = newId();
      const [full, thumb] = await Promise.all(
        SIZES.map((size) =>
          createPresignedPost(presigner, {
            Bucket,
            Key: tmpKey(listId, uploadId, size),
            Expires: UPLOAD_SECONDS,
            Fields: { 'Content-Type': contentType },
            Conditions: [
              ['content-length-range', 1, LIMITS.imageBytes],
              ['eq', '$Content-Type', contentType],
            ],
          }),
        ),
      );
      // Local dev: upload through a path on the site, which the dev server proxies.
      const viaPath = (post: {
        url: string;
        fields: Record<string, string>;
      }) =>
        config.S3_PUBLIC_PATH
          ? {
              ...post,
              url: `${config.S3_PUBLIC_PATH}${new URL(post.url).pathname}`,
            }
          : post;
      return {
        uploadId,
        full: viaPath(full!),
        thumb: viaPath(thumb!),
        maxBytes: LIMITS.imageBytes,
        expiresInSeconds: UPLOAD_SECONDS,
      };
    },

    async promote(listId, uploadId) {
      const key = newId();
      const types = {} as Record<ImageSize, ImageContentType>;
      for (const size of SIZES) {
        const source = tmpKey(listId, uploadId, size);
        const meta = await head(source);
        if (!meta) {
          throw new ApiError(
            422,
            'upload_missing',
            `The ${size} file was not uploaded`,
          );
        }
        const type = meta.ContentType;
        if (
          (meta.ContentLength ?? 0) < 1 ||
          (meta.ContentLength ?? 0) > LIMITS.imageBytes ||
          !isImageType(type)
        ) {
          throw new ApiError(
            422,
            'upload_invalid',
            `The ${size} file is not an allowed image`,
          );
        }
        // The file must really be what it claims.
        const first = await s3
          .send(
            new GetObjectCommand({ Bucket, Key: source, Range: 'bytes=0-11' }),
          )
          .catch((error: unknown) => {
            if ((error as { name?: string }).name !== 'NoSuchKey') throw error;
            throw new ApiError(
              422,
              'upload_missing',
              `The ${size} file was not uploaded`,
            );
          });
        const bytes = await first.Body!.transformToByteArray();
        if (!LOOKS_LIKE[type](Buffer.from(bytes))) {
          throw new ApiError(
            422,
            'upload_invalid',
            `The ${size} file is not a valid ${type} image`,
          );
        }
        types[size] = type;
      }
      try {
        for (const size of SIZES) {
          await s3.send(
            new CopyObjectCommand({
              Bucket,
              CopySource: `${Bucket}/${tmpKey(listId, uploadId, size)}`,
              Key: imageKey(listId, key, size),
              MetadataDirective: 'REPLACE',
              ContentType: types[size],
              CacheControl: 'public, max-age=31536000, immutable',
            }),
          );
          await s3.send(
            new DeleteObjectCommand({
              Bucket,
              Key: tmpKey(listId, uploadId, size),
            }),
          );
        }
      } catch (error) {
        // Don't leave half a picture behind.
        await deletePrefix(`img/lists/${listId}/${key}/`);
        // Deleted since it was checked above.
        if ((error as { name?: string }).name === 'NoSuchKey') {
          throw new ApiError(
            422,
            'upload_missing',
            'The picture was not uploaded',
          );
        }
        throw error;
      }
      return key;
    },

    async deleteImage(listId, key) {
      await deletePrefix(`img/lists/${listId}/${key}/`);
    },

    async deleteListImages(listId) {
      await deletePrefix(`img/lists/${listId}/`);
      await deletePrefix(`tmp/${listId}/`);
    },

    async read(key) {
      try {
        const out = await s3.send(new GetObjectCommand({ Bucket, Key: key }));
        return {
          body: out.Body!.transformToWebStream(),
          contentType: out.ContentType,
          length: out.ContentLength,
        };
      } catch (error) {
        if ((error as { name?: string }).name === 'NoSuchKey') return null;
        throw error;
      }
    },
  };
}
