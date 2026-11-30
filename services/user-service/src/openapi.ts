/* eslint-disable @typescript-eslint/naming-convention -- keys are routes ("GET /posts/{id}"), status codes and media types */
import { USER_ROLES } from '@the-scroll/types';
import { s, statusDoc, type ApiDocs, type RouteDoc } from '@the-scroll/backend-core';

const user = s.type('UserProfile');
const limit = 'How many to return.';
const password = s.str('The account password, asked again for a sensitive change.');
const ids = s.arr(s.str());

const social = (summary: string, tag = 'follows'): RouteDoc => ({
	summary,
	tag,
	access: 'session',
	description: 'Idempotent; the account cannot target itself or the platform account.',
	errors: { 404: 'No such account.' },
});

/** What user-service answers, keyed `METHOD /path`; checked by `tests/unit/openapi.spec.ts`. */
export const apiDocs: ApiDocs = {
	'POST /auth/check': {
		summary: 'Is an email or a username free',
		tag: 'auth',
		access: 'public',
		body: s.obj({ email: s.str(), username: s.str() }),
		returns: {
			emailAvailable: s.bool(),
			emailBlocked: s.bool('The email belongs to a banned account and can never register.'),
			usernameAvailable: s.bool(),
		},
		errors: { 429: 'Too many calls from this address.' },
	},
	'POST /auth/register': {
		summary: 'Start a registration',
		description:
			'Creates a pending registration and queues the confirmation mail; the account exists only after the link is opened.',
		tag: 'auth',
		access: 'public',
		body: s.obj(
			{
				email: s.str('', { format: 'email' }),
				username: s.str('3 to 32 characters.'),
				password: s.str('8 to 128 characters; stored only as a bcrypt hash.'),
				replacesID: s.uuid('A pending registration this one replaces.'),
			},
			['email', 'username', 'password'],
		),
		returns: {
			pendingID: s.uuid(),
			status: s.oneOf(['PENDING', 'SENT', 'FAILED', 'CONFIRMED']),
		},
		errors: {
			409: 'Email or username taken, or the email is blocked.',
			429: 'Too many calls from this address.',
		},
	},
	'POST /auth/register/resend': {
		summary: 'Send the confirmation mail again',
		tag: 'auth',
		access: 'public',
		body: s.obj({ id: s.uuid('Pending registration id.') }, ['id']),
		returns: { status: s.str(), retryAfter: s.int('Seconds until another mail may be sent.') },
		errors: { 429: 'Too soon.' },
	},
	'GET /auth/register/status/{id}': {
		summary: 'State of a pending registration',
		tag: 'auth',
		access: 'public',
		returns: { status: s.str(), retryAfter: s.int(), error: s.str() },
	},
	'POST /auth/verify': {
		summary: 'Confirm a registration with the mailed token',
		tag: 'auth',
		access: 'public',
		body: s.obj({ token: s.str('16 to 128 characters.') }, ['token']),
		errors: { 429: 'Too many calls from this address.' },
	},
	'POST /auth/login': {
		summary: 'Sign in',
		description:
			'Sets the `accessToken` session cookie. Failed attempts are counted per login name and per address; a banned account is told so only after a correct password.',
		tag: 'auth',
		access: 'public',
		body: s.obj({ loginName: s.str('Username or email.'), password: s.str() }, [
			'loginName',
			'password',
		]),
		returns: {
			retryAfter: s.int(
				'With `tooManyAttempts`: seconds until the window ends at the latest.',
			),
		},
		errors: { 403: '`accountBanned`.', 429: '`tooManyAttempts`.' },
	},
	'POST /auth/forgot': {
		summary: 'Ask for a password reset mail',
		description: 'Answers success for any well-formed email, whether or not an account has it.',
		tag: 'auth',
		access: 'public',
		body: s.obj({ email: s.str('', { format: 'email' }) }, ['email']),
		errors: { 429: 'One link a minute per account.' },
	},
	'POST /auth/reset': {
		summary: 'Set a new password with the mailed token',
		description:
			'The token lives one hour and is stored only as a hash; all sessions of the account end.',
		tag: 'auth',
		access: 'public',
		body: s.obj({ token: s.str(), password: s.str('8 to 128 characters.') }, [
			'token',
			'password',
		]),
	},
	'POST /auth/email/confirm': {
		summary: 'Confirm a new email address',
		description:
			'The link goes to the new address; the once-per-30-days limit is checked again here.',
		tag: 'auth',
		access: 'public',
		body: s.obj({ token: s.str() }, ['token']),
	},
	'POST /auth/logout': { summary: 'End the session', tag: 'auth', access: 'session' },

	'GET /users/me': {
		summary: 'The signed-in account',
		tag: 'users',
		access: 'session',
		returns: { userData: user },
	},
	'DELETE /users/me': {
		summary: 'Delete the account',
		description:
			'Irreversible, asks for the password. post-service first removes the posts, files, vectors and reactions, then the account row goes.',
		tag: 'account',
		access: 'session',
		body: s.obj({ password }, ['password']),
	},
	'PUT /users/me/password': {
		summary: 'Change the password',
		description: 'Ends the other sessions of the account.',
		tag: 'account',
		access: 'session',
		body: s.obj({ currentPassword: s.str(), newPassword: s.str('8 to 128 characters.') }, [
			'currentPassword',
			'newPassword',
		]),
	},
	'PUT /users/me/username': {
		summary: 'Rename the account',
		description: 'Allowed once per 30 days; the old name is freed.',
		tag: 'account',
		access: 'session',
		body: s.obj({ userName: s.str('3 to 32 characters.'), password }, ['userName', 'password']),
		errors: { 429: '`tooSoon` with `retryAfter`.' },
	},
	'POST /users/me/email': {
		summary: 'Ask to change the email',
		description:
			'Mails a link to the new address; the address changes only when it is opened. Once per 30 days.',
		tag: 'account',
		access: 'session',
		body: s.obj({ email: s.str('', { format: 'email' }), password }, ['email', 'password']),
		errors: { 429: '`tooSoon` with `retryAfter`.' },
	},
	'PUT /users/me/profile': {
		summary: 'Replace the profile fields',
		description:
			'Full replacement; `null` clears a field. Image URLs must be media-service files, never external addresses.',
		tag: 'profile',
		access: 'session',
		body: s.obj(
			{
				visibleName: s.str('Up to 50 characters, or null.'),
				avatarUrl: s.str('/api/media/file/<uuid>.<ext>, or null.'),
				bannerUrl: s.str('Same shape, or null.'),
				bannerGradient: s.obj({ from: s.str(), to: s.str() }, ['from', 'to'], 'Or null.'),
			},
			['visibleName', 'avatarUrl', 'bannerUrl', 'bannerGradient'],
		),
		returns: { userData: user },
	},
	'GET /users/me/settings': {
		summary: 'Own settings',
		tag: 'settings',
		access: 'session',
		returns: {
			settings: s.type('UserSettings'),
			isStored: s.bool('False when nothing was saved yet.'),
		},
	},
	'PUT /users/me/settings': {
		summary: 'Save own settings',
		description: 'Theme choice and custom themes, validated and size-limited.',
		tag: 'settings',
		access: 'session',
		body: s.type('UserSettings'),
		returns: { settings: s.type('UserSettings') },
	},
	'GET /users/me/following-ids': {
		summary: 'Ids of the accounts the viewer follows',
		tag: 'follows',
		access: 'session',
		raw: s.obj({ userIDs: ids }, ['userIDs']),
	},
	'GET /users/me/hidden-ids': {
		summary: 'Ids of accounts blocked or muted by the viewer or blocking the viewer',
		tag: 'follows',
		access: 'session',
		raw: s.obj({ userIDs: ids }, ['userIDs']),
	},
	'GET /users/me/blocks': {
		summary: 'Blocked and muted accounts',
		tag: 'follows',
		access: 'session',
		returns: { blocked: s.type('AuthorProfile', true), muted: s.type('AuthorProfile', true) },
	},
	'POST /users/by-ids': {
		summary: 'Resolve account ids to profiles',
		description: 'Called by post-service; `activeOnly` leaves banned accounts out.',
		tag: 'users',
		access: 'public',
		body: s.obj({ userIDs: ids, activeOnly: s.bool() }, ['userIDs']),
		returns: { users: s.type('AuthorProfile', true) },
	},
	'POST /users/by-names': {
		summary: 'Resolve usernames to accounts',
		description: 'Used to decide which @mentions are real accounts.',
		tag: 'users',
		access: 'public',
		body: s.obj({ userNames: s.arr(s.str()) }, ['userNames']),
		returns: { users: s.type('AuthorProfile', true) },
	},
	'GET /users/search/{query}': {
		summary: 'Find accounts by name',
		description:
			'Username or visible name, banned accounts left out. `hints=true` (needs a session) is the lighter answer for the @mention list.',
		tag: 'search',
		access: 'public',
		query: {
			'match?': '`prefix` (default) or `contains`.',
			'limit?': `${limit} 1 to 30, default 8.`,
			'hints?': '`true` for mention hints.',
		},
		returns: { users: s.type('UserProfile', true) },
	},
	'GET /users/{userName}': {
		summary: 'Public profile of an account',
		tag: 'users',
		access: 'public',
		returns: { userData: user },
		errors: { 404: 'No such account.' },
	},
	'PUT /users/{userName}/roles': {
		summary: 'Replace an account’s roles',
		description: 'Admin only, never one’s own account.',
		tag: 'admin',
		access: 'admin',
		body: s.obj({ roles: s.arr(s.oneOf(USER_ROLES)) }, ['roles']),
		returns: { userData: user },
	},
	'PUT /users/{userName}/follow': social('Follow an account'),
	'DELETE /users/{userName}/follow': social('Stop following an account'),
	'GET /users/{userName}/follow-stats': {
		summary: 'Follower counts and the viewer’s relation to the account',
		tag: 'follows',
		access: 'public',
		returns: { stats: s.type('FollowStats') },
	},
	'PUT /users/{userName}/block': social('Block an account'),
	'DELETE /users/{userName}/block': social('Unblock an account'),
	'PUT /users/{userName}/mute': social('Mute an account'),
	'DELETE /users/{userName}/mute': social('Unmute an account'),

	'GET /users/admin/users': {
		summary: 'List accounts',
		description:
			'By name (or email, for admins), optionally only banned ones; emails are sent to admins only.',
		tag: 'admin',
		access: 'moderator',
		query: { 'query?': 'Part of a name.', 'banned?': '`true` for banned accounts only.' },
		returns: { users: s.type('AdminUser', true) },
	},
	'GET /users/admin/metrics': {
		summary: 'Account counters',
		tag: 'admin',
		access: 'moderator',
		returns: { metrics: s.type('UserMetrics') },
	},
	'GET /users/admin/message-reports': {
		summary: 'Reports on direct messages',
		description:
			'The stored copy taken at report time, with the messages around it; moderators read messages only here.',
		tag: 'admin',
		access: 'moderator',
		returns: { reports: s.type('MessageReportItem', true) },
	},
	'DELETE /users/admin/message-reports/{id}': {
		summary: 'Close a message report',
		tag: 'admin',
		access: 'moderator',
		errors: { 404: 'No such report.' },
	},
	'GET /users/admin/replicas': {
		summary: 'Load of every replica of every service',
		description: 'Resolves each service name to its replicas and asks each `/internal/status`.',
		tag: 'admin',
		access: 'admin',
		returns: { services: s.type('ServiceReplicas', true) },
	},
	'POST /users/admin/users/{userName}/ban': {
		summary: 'Ban an account',
		description:
			'Ends its sessions and bars its email from registering again. Nobody bans an admin, a moderator only an admin does, nobody themselves.',
		tag: 'admin',
		access: 'moderator',
		body: s.obj({ reason: s.str('Up to 300 characters.') }),
		errors: { 404: 'No such account.' },
	},
	'DELETE /users/admin/users/{userName}/ban': {
		summary: 'Lift a ban',
		tag: 'admin',
		access: 'moderator',
		errors: { 404: 'No such account.' },
	},

	'GET /notifications/': {
		summary: 'Own notifications',
		description:
			'Follows, replies, mentions, likes and reposts; opening the list reads nothing.',
		tag: 'notifications',
		access: 'session',
		returns: { notifications: s.type('NotificationItem', true), unreadCount: s.int() },
	},
	'POST /notifications/read': {
		summary: 'Mark notifications read',
		description: 'Without `ids` everything is marked, with them only those (own ones).',
		tag: 'notifications',
		access: 'session',
		body: s.obj({ ids: ids }),
		returns: { unreadCount: s.int() },
	},

	'GET /messages/': {
		summary: 'Inbox',
		tag: 'messages',
		access: 'session',
		returns: { conversations: s.type('ConversationSummary', true), unreadCount: s.int() },
	},
	'GET /messages/with/{userName}': {
		summary: 'The newest messages with one account, oldest first',
		tag: 'messages',
		access: 'session',
		query: { 'cursor?': 'Page marker; pages further back.' },
		returns: {
			with: s.type('AuthorProfile'),
			messages: s.type('DirectMessage', true),
			nextCursor: s.str(),
		},
		errors: { 403: '`blocked` in either direction.', 404: 'No such account.' },
	},
	'POST /messages/with/{userName}': {
		summary: 'Send a message',
		description: 'Published to the recipient’s live stream. No attachments.',
		tag: 'messages',
		access: 'session',
		body: s.obj({ content: s.str('Up to 2000 characters.') }, ['content']),
		returns: { message: s.type('DirectMessage'), retryAfter: s.int() },
		errors: { 403: '`blocked` in either direction.', 429: 'Too many messages.' },
	},
	'POST /messages/with/{userName}/typing': {
		summary: 'Tell the other person the viewer is typing',
		description: 'Short-lived, never stored.',
		tag: 'messages',
		access: 'session',
	},
	'POST /messages/with/{userName}/read': {
		summary: 'Mark everything the other person sent as read',
		tag: 'messages',
		access: 'session',
		returns: { unreadCount: s.int() },
	},
	'GET /messages/search': {
		summary: 'Search the viewer’s own conversations',
		tag: 'messages',
		access: 'session',
		query: { q: 'Words to look for.' },
		returns: { hits: s.type('MessageSearchHit', true) },
	},
	'POST /messages/delivered': {
		summary: 'Report that these messages reached the client',
		tag: 'messages',
		access: 'session',
		body: s.obj({ messageIDs: ids }, ['messageIDs']),
	},
	'PUT /messages/{id}': {
		summary: 'Edit own message',
		tag: 'messages',
		access: 'session',
		body: s.obj({ content: s.str('Up to 2000 characters.') }, ['content']),
		returns: { message: s.type('DirectMessage') },
		errors: { 404: 'No such message or not the account’s own.' },
	},
	'DELETE /messages/{id}': {
		summary: 'Delete own message for both people',
		tag: 'messages',
		access: 'session',
		errors: { 404: 'No such message or not the account’s own.' },
	},
	'POST /messages/{id}/report': {
		summary: 'Report a received message',
		description: 'Stores a copy with its context for moderators.',
		tag: 'messages',
		access: 'session',
		body: s.obj({ reason: s.str('Up to 500 characters.') }),
	},

	'POST /internal/notifications': {
		summary: 'Create notifications',
		description:
			'From post-service for replies, mentions, likes and reposts; never for oneself.',
		tag: 'internal',
		access: 'internal',
		body: s.obj(
			{
				items: s.arr(
					s.obj(
						{
							recipientID: s.str(),
							actorID: s.str(),
							type: s.oneOf(['REPLY', 'MENTION', 'LIKE', 'REPOST']),
							postID: s.str(),
						},
						['recipientID', 'actorID', 'type', 'postID'],
					),
				),
			},
			['items'],
		),
	},
	'GET /internal/unread/{userID}': {
		summary: 'Unread counts of an account',
		description: 'Read by realtime-service when a stream opens.',
		tag: 'internal',
		access: 'internal',
		raw: s.obj({ notifications: s.int(), messages: s.int() }),
	},
	'POST /internal/system-messages': {
		summary: 'Send a message from the platform account',
		tag: 'internal',
		access: 'internal',
		body: s.obj({ recipientID: s.str(), text: s.str('Up to 2000 characters.') }, [
			'recipientID',
			'text',
		]),
	},
	'POST /internal/mail-result': {
		summary: 'Report how a mail was sent',
		description: 'From mail-worker; moves a registration or an email change on.',
		tag: 'internal',
		access: 'internal',
		body: s.obj(
			{
				kind: s.oneOf(['verification', 'emailChange']),
				refID: s.str(),
				ok: s.bool(),
				error: s.str(),
			},
			['kind', 'refID', 'ok'],
		),
	},
	'POST /internal/purge': {
		summary: 'Delete expired rows',
		description: 'Old pending registrations, used or expired tokens; run by jobs-worker.',
		tag: 'internal',
		access: 'internal',
	},
	'GET /internal/blocks/check': {
		summary: 'Has either account blocked the other',
		tag: 'internal',
		access: 'internal',
		query: { a: 'First account id.', b: 'Second account id.' },
		returns: { isBlocked: s.bool() },
	},
	...statusDoc,
};
