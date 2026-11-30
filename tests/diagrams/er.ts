/* eslint-disable @typescript-eslint/naming-convention -- keys are "Model.relationField" */
/**
 * Writes `docs/diagrams/er-<database>.mmd` (Mermaid `erDiagram`) from each service's Prisma
 * schema, so the entity-relationship diagrams cannot drift from the real tables.
 *
 *     npm run diagrams
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');

/** `parts` splits a big schema into figures that stay readable on a page; each lists its models. */
const DATABASES: { name: string; service: string; parts?: Record<string, string[]> }[] = [
	{
		name: 'users',
		service: 'user-service',
		parts: {
			account: [
				'User',
				'Session',
				'EmailChange',
				'PasswordReset',
				'PendingRegistration',
				'UserSettings',
				'BlockedEmail',
			],
			social: ['User', 'Follow', 'Notification', 'Block', 'Mute'],
			messages: ['User', 'Conversation', 'Message', 'MessageReport'],
		},
	},
	{
		name: 'posts',
		service: 'post-service',
		parts: {
			core: ['Post', 'PostTag', 'PostMention', 'PostLike', 'PostView'],
			moderation: ['Post', 'Report', 'Bookmark', 'Repost', 'VectorViolation'],
		},
	},
	{ name: 'media', service: 'media-service' },
];

/** Ukrainian relationship labels by `Model.relationField`; the field name is the fallback. */
const LABELS: Record<string, string> = {
	'Session.user': 'має сесії',
	'EmailChange.user': 'змінює пошту',
	'PasswordReset.user': 'скидає пароль',
	'UserSettings.user': 'має налаштування',
	'Follow.follower': 'стежить',
	'Follow.followee': 'має підписників',
	'Notification.recipient': 'отримує',
	'Notification.actor': 'викликає',
	'Block.blocker': 'блокує',
	'Block.blocked': 'заблокований',
	'Mute.muter': 'ігнорує',
	'Mute.muted': 'ігнорований',
	'Conversation.userA': 'учасник А',
	'Conversation.userB': 'учасник Б',
	'Message.conversation': 'містить',
	'Message.sender': 'надсилає',
	'MessageReport.reporter': 'скаржиться',
	'Post.parent': 'відповідь на',
	'PostTag.post': 'має хештеги',
	'PostMention.post': 'згадує',
	'PostLike.post': 'вподобано',
	'PostView.post': 'переглянуто',
	'Report.post': 'має скарги',
	'Bookmark.post': 'збережено',
	'Repost.post': 'поширено',
	'MediaUsage.file': 'використовується',
};

interface Field {
	name: string;
	type: string;
	optional: boolean;
	list: boolean;
	attrs: string;
}

interface Model {
	name: string;
	fields: Field[];
	compositeKey: string[];
}

function parse(source: string) {
	const models: Model[] = [];
	const enums = new Set<string>();

	for (const match of source.matchAll(/^enum (\w+) \{/gm)) {
		enums.add(match[1]);
	}

	for (const match of source.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
		const fields: Field[] = [];
		let compositeKey: string[] = [];

		for (const raw of match[2].split('\n')) {
			const line = raw.replace(/\/\/.*$/, '').trim();

			if (!line) {
				continue;
			}

			const key = line.match(/^@@id\(\[([^\]]+)\]\)/);

			if (key) {
				compositeKey = key[1].split(',').map((x) => x.trim());
				continue;
			}

			const field = line.match(/^(\w+)\s+(\w+)(\[\])?(\?)?\s*(.*)$/);

			if (field && !line.startsWith('@@')) {
				fields.push({
					name: field[1],
					type: field[2],
					list: Boolean(field[3]),
					optional: Boolean(field[4]),
					attrs: field[5],
				});
			}
		}

		models.push({ name: match[1], fields, compositeKey });
	}

	return { models, enums };
}

function diagram(source: string, only?: string[]): string {
	const parsed = parse(source);
	const { enums } = parsed;
	const models = only ? parsed.models.filter((m) => only.includes(m.name)) : parsed.models;
	const names = new Set(models.map((m) => m.name));
	const out = ['erDiagram'];

	for (const model of models) {
		out.push(`    ${model.name} {`);

		for (const field of model.fields) {
			if (names.has(field.type)) {
				continue;
			}

			const marks: string[] = [];

			if (field.attrs.includes('@id') || model.compositeKey.includes(field.name)) {
				marks.push('PK');
			}

			if (
				new RegExp(`@relation\\(.*fields: \\[${field.name}\\]`).test(
					model.fields.map((f) => f.attrs).join('\n'),
				)
			) {
				marks.push('FK');
			}

			if (field.attrs.includes('@unique') && !marks.includes('PK')) {
				marks.push('UK');
			}

			const type = `${enums.has(field.type) ? 'Enum' : field.type}${field.list ? '[]' : ''}`;
			out.push(`        ${type} ${field.name}${marks.length ? ` ${marks.join(',')}` : ''}`);
		}

		out.push('    }');
	}

	for (const model of models) {
		for (const field of model.fields) {
			const relation = field.attrs.match(/@relation\((?:"[^"]*",\s*)?fields: \[(\w+)\]/);

			if (!names.has(field.type) || !relation) {
				continue;
			}

			const fk = model.fields.find((f) => f.name === relation[1])!;
			const unique = fk.attrs.includes('@unique') || fk.attrs.includes('@id');
			const parent = field.optional ? '|o' : '||';
			const child = unique ? 'o|' : 'o{';
			const label = LABELS[`${model.name}.${field.name}`] ?? field.name;
			out.push(`    ${field.type} ${parent}--${child} ${model.name} : "${label}"`);
		}
	}

	return `${out.join('\n')}\n`;
}

mkdirSync(path.join(ROOT, 'docs/diagrams'), { recursive: true });

for (const { name, service, parts } of DATABASES) {
	const source = readFileSync(
		path.join(ROOT, 'services', service, 'prisma/schema.prisma'),
		'utf8',
	);
	const outputs = parts
		? Object.entries(parts).map(([part, only]) => [`${name}-${part}`, diagram(source, only)])
		: [[name, diagram(source)]];

	for (const [file, text] of outputs) {
		writeFileSync(path.join(ROOT, `docs/diagrams/er-${file}.mmd`), text);
		console.log(`docs/diagrams/er-${file}.mmd`);
	}
}
