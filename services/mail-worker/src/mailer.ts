import nodemailer from 'nodemailer';
import process from 'node:process';

const config = {
	isProd: process.env.NODE_ENV === 'production',
	smtp: {
		host: process.env.SMTP_HOST,
		port: Number(process.env.SMTP_PORT) || 587,
		user: process.env.SMTP_USER,
		password: process.env.SMTP_PASSWORD,
		from: process.env.SMTP_FROM || 'The Scroll <no-reply@localhost>',
	},
};

export interface MailResult {
	ok: boolean;
	error?: string;
}

const transporter = config.smtp.host
	? nodemailer.createTransport({
			host: config.smtp.host,
			port: config.smtp.port,
			secure: config.smtp.port === 465,
			auth:
				config.smtp.user && config.smtp.password
					? { user: config.smtp.user, pass: config.smtp.password }
					: undefined,
		})
	: null;

export async function verifyMailer(log: (message: string) => void) {
	if (!transporter) {
		log('SMTP_HOST is not set: verification links will be printed to the console.');
		return;
	}

	try {
		await transporter.verify();
		log(`SMTP connection to ${config.smtp.host}:${config.smtp.port} is OK.`);
	} catch (error) {
		log(`SMTP check failed: ${error instanceof Error ? error.message : 'unknown error'}`);
	}
}

interface LinkMail {
	to: string;
	url: string;
	subject: string;
	title: string;
	intro: string;
	button: string;
	/** What the plain-text part says before the link. */
	text: string;
	/** Shown under the button: why the person got this and that it is safe to ignore. */
	ignore: string;
	devLabel: string;
}

function buildHtml({ url, title, intro, button, ignore }: LinkMail) {
	return `<div style="font-family:sans-serif;max-width:480px;margin:auto">
<h2>${title}</h2>
<p>${intro}</p>
<p><a href="${url}" style="display:inline-block;padding:10px 20px;background:#2563eb;color:#fff;text-decoration:none;border-radius:8px">${button}</a></p>
<p style="color:#64748b;font-size:13px">If the button does not work, open this link:<br>${url}</p>
<p style="color:#64748b;font-size:13px">${ignore}</p>
</div>`;
}

async function sendLinkMail(mail: LinkMail): Promise<MailResult> {
	const { to, url } = mail;

	if (!transporter) {
		if (config.isProd) {
			return { ok: false, error: 'Mail transport is not configured.' };
		}

		console.log(`[dev mail] ${mail.devLabel} for ${to}: ${url}`);
		return { ok: true };
	}

	try {
		const info = await transporter.sendMail({
			from: config.smtp.from,
			to,
			subject: mail.subject,
			text: `${mail.text} ${url}`,
			html: buildHtml(mail),
		});

		if (info.rejected.length > 0 || !info.accepted.includes(to)) {
			return { ok: false, error: 'The mail server rejected the recipient address.' };
		}

		return { ok: true };
	} catch (error) {
		console.error(`Failed to send ${mail.devLabel}:`, error);
		return { ok: false, error: 'Could not send the email. Try again later.' };
	}
}

function verification(to: string, url: string) {
	return {
		to,
		url,
		subject: 'Confirm your email - The Scroll',
		title: 'Confirm your email',
		intro: 'Press the button to finish creating your The Scroll account.',
		button: 'Confirm email',
		text: 'Confirm your email to finish registration:',
		ignore: 'If you did not register, just ignore this email.',
		devLabel: 'verification link',
	};
}

function passwordReset(to: string, url: string) {
	return {
		to,
		url,
		subject: 'Reset your password - The Scroll',
		title: 'Choose a new password',
		intro: 'Press the button to choose a new password for your The Scroll account. The link works once and for one hour.',
		button: 'Choose a new password',
		text: 'Choose a new password:',
		ignore: 'If you did not ask for this, ignore this email: your password stays as it is.',
		devLabel: 'password reset link',
	};
}

function emailChange(to: string, url: string) {
	return {
		to,
		url,
		subject: 'Confirm your new email - The Scroll',
		title: 'Confirm your new email',
		intro: 'Press the button to use this address for your The Scroll account. The link works once and for one hour.',
		button: 'Confirm new email',
		text: 'Confirm your new email:',
		ignore: 'If you did not ask for this, ignore this email: nothing changes.',
		devLabel: 'email change link',
	};
}

export type MailKind = 'verification' | 'passwordReset' | 'emailChange';

const templates = { verification, passwordReset, emailChange };

/** Builds the mail for a queued request and hands it to the SMTP server. */
export function sendMail(kind: MailKind, to: string, url: string): Promise<MailResult> {
	return sendLinkMail(templates[kind](to, url));
}
