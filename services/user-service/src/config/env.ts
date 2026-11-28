import 'dotenv/config';
import process from 'node:process';

const port = Number(process.env.PORT_USERS_SERVICE);
const cookieSecret = process.env.USER_SERVICE_COOKIE_SECRET;
const isProd = process.env.NODE_ENV === 'production';

if (!port || Number.isNaN(port)) {
	throw new Error('PORT_USERS_SERVICE is undefined or invalid');
}

if (!cookieSecret) {
	throw new Error('USER_SERVICE_COOKIE_SECRET is undefined');
}

const smtpHost = process.env.SMTP_HOST;

if (isProd && !smtpHost) {
	throw new Error('SMTP_HOST is undefined');
}

const number = (name: string, fallback: number) => Number(process.env[name] ?? fallback);

export const config = {
	port,
	cookieSecret,
	isProd,
	internalMediaServiceUrl: process.env.INTERNAL_MEDIA_SERVICE_URL,
	internalPostServiceUrl:
		process.env.INTERNAL_POST_SERVICE_URL ||
		`http://127.0.0.1:${process.env.PORT_POSTS_SERVICE || 3002}`,
	internalApiToken: process.env.INTERNAL_API_TOKEN,
	// `name=url,...` of every service the admin Replicas page polls. In production the host is the
	// compose service name, which Docker DNS answers with one address per replica.
	statusTargets: (
		process.env.STATUS_TARGETS ??
		[
			['user-service', process.env.PORT_USERS_SERVICE],
			['post-service', process.env.PORT_POSTS_SERVICE],
			['media-service', process.env.PORT_MEDIA_SERVICE],
			['vector-service', process.env.PORT_VECTOR_SERVICE],
		]
			.map(([name, port]) => `${name}=http://127.0.0.1:${port}`)
			.join(',')
	)
		.split(',')
		.filter(Boolean)
		.map((entry) => {
			const [name, url] = entry.trim().split('=');
			return { name, url };
		}),
	// Per 15 minutes. Failed attempts on one login name; all sign-in and registration calls from one IP.
	authNameAttempts: number('AUTH_NAME_ATTEMPTS', 10),
	authIpAttempts: number('AUTH_IP_ATTEMPTS', 300),
	appPublicUrl: process.env.APP_PUBLIC_URL || 'http://localhost:3000',
	// Follows the public address: a Secure cookie is not stored over plain http (dev on localhost).
	cookieSecure: (process.env.APP_PUBLIC_URL ?? '').startsWith('https://'),
	smtp: {
		host: smtpHost,
		port: Number(process.env.SMTP_PORT) || 587,
		user: process.env.SMTP_USER,
		password: process.env.SMTP_PASSWORD,
		from: process.env.SMTP_FROM || 'The Scroll <no-reply@localhost>',
	},
};
