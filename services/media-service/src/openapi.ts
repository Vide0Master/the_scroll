/* eslint-disable @typescript-eslint/naming-convention -- keys are routes ("GET /posts/{id}"), status codes and media types */
import { s, statusDoc, type ApiDocs } from '@the-scroll/backend-core';

/** What media-service answers, keyed `METHOD /path`. Files themselves are served statically at `/media/file/<uuid>.<ext>`. */
export const apiDocs: ApiDocs = {
	'POST /media/upload': {
		summary: 'Upload one image',
		description:
			'Multipart upload, up to 50 MB; the mimetype is checked and the stored name is generated, never the client’s. An oversized stream is deleted and refused. The file stays unused until a post or profile reports it.',
		tag: 'media',
		access: 'session',
		body: {
			type: 'object',
			properties: { file: { type: 'string', format: 'binary' } },
			required: ['file'],
		},
		returns: { file: s.type('MediaEntity') },
		errors: {
			413: 'The file is larger than the limit.',
			415: 'The file is not an allowed image type.',
		},
	},
	'PUT /internal/media/usage': {
		summary: 'Declare which files an entity uses',
		description:
			'Declarative: the full file list of one post, avatar or banner; an empty list releases them. Services call it inside their own write, so a refusal rolls the write back.',
		tag: 'internal',
		access: 'internal',
		body: s.obj(
			{
				ownerID: s.str('The session user doing the write.'),
				usages: s.arr(
					s.obj(
						{
							kind: s.oneOf(['post', 'avatar', 'banner']),
							refID: s.str('Id of the post or the user.'),
							urls: s.arr(s.str()),
						},
						['kind', 'refID', 'urls'],
					),
				),
			},
			['ownerID', 'usages'],
		),
		errors: { 403: 'A listed file was uploaded by someone else.' },
	},
	'POST /internal/media/sweep': {
		summary: 'Delete files nobody uses',
		description:
			'Dry run unless `dryRun` is false; files younger than the grace period and legacy files are kept.',
		tag: 'internal',
		access: 'internal',
		body: s.obj({
			dryRun: s.bool('Default true.'),
			graceMs: s.int('Minimum age of a file to be deleted.'),
			ownerID: s.str('Only this uploader’s files.'),
		}),
		returns: { result: s.obj({}, [], 'Counts of what was (or would be) removed.') },
	},
	...statusDoc,
};
