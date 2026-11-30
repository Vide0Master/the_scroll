export const FRONTEND_PORT = process.env.PORT_FRONTEND ?? '3020';
export const BASE_URL = `http://localhost:${FRONTEND_PORT}`;
/** The same `/api/<service>/...` paths the browser uses; the Vite proxy strips `/api`. */
export const API_URL = `${BASE_URL}/api`;

export const SERVICE_PORTS = {
	users: Number(process.env.PORT_USERS_SERVICE ?? 3021),
	posts: Number(process.env.PORT_POSTS_SERVICE ?? 3022),
	media: Number(process.env.PORT_MEDIA_SERVICE ?? 3023),
	vector: Number(process.env.PORT_VECTOR_SERVICE ?? 3024),
	realtime: Number(process.env.PORT_REALTIME_SERVICE ?? 3025),
};

/**
 * With `PW_SPOOF_IP=1` every client context gets its own made-up address in `X-Forwarded-For`.
 * Against the production gateway (which trusts that header from private networks and limits
 * requests per address) the whole suite would otherwise be one address and be rate-limited.
 */
export function forwardedFor(): Record<string, string> {
	if (process.env.PW_SPOOF_IP !== '1') {
		return {};
	}

	const octet = () => Math.floor(Math.random() * 254) + 1;
	// eslint-disable-next-line @typescript-eslint/naming-convention
	return { 'x-forwarded-for': `10.${octet()}.${octet()}.${octet()}` };
}
