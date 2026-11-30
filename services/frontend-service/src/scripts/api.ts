import axios, { isAxiosError } from 'axios';
import type { Types, UserSettings } from '@the-scroll/types';

export const apiClient = axios.create({
	baseURL: '/api',
	headers: {
		// eslint-disable-next-line @typescript-eslint/naming-convention
		'Content-Type': 'application/json',
	},
	timeout: 10000,
	withCredentials: true,
});

export interface ApiErrorInfo {
	code?: string;
	status?: number;
	retryAfter?: number;
}

// Backend errors come back as { errorDetails: { code }, retryAfter? } with a 4xx status.
export function getApiError(error: unknown): ApiErrorInfo {
	if (isAxiosError(error)) {
		return {
			code: error.response?.data?.errorDetails?.code,
			status: error.response?.status,
			retryAfter: error.response?.data?.retryAfter,
		};
	}

	return {};
}

// Looking a profile up by name: besides the backend's own "noUser", the router rejects names it
// cannot route (too long: 414, malformed: 400, unknown route: 404); all mean "no such profile".
export function isProfileNotFound(info: ApiErrorInfo): boolean {
	return (
		info.code === 'noUser' || info.status === 404 || info.status === 414 || info.status === 400
	);
}

export const api = {
	auth: {
		checkUsername: async (username: string) => {
			const response = await apiClient.post<Types['api']['auth']['checkAvailable']['res']>(
				'/auth/check',
				{ username },
			);
			return response.data.usernameAvailable;
		},
		checkEmail: async (email: string) => {
			const response = await apiClient.post<Types['api']['auth']['checkAvailable']['res']>(
				'/auth/check',
				{ email },
			);
			// `isBlocked`: the email belongs to a banned account, which is a different message than "taken".
			return {
				isAvailable: response.data.emailAvailable ?? false,
				isBlocked: response.data.emailBlocked ?? false,
			};
		},
		register: async (data: Types['api']['auth']['register']['req']) => {
			const response = await apiClient.post<Types['api']['auth']['register']['res']>(
				'/auth/register',
				data,
			);
			return response.data;
		},
		resend: async (id: string) => {
			const response = await apiClient.post<Types['api']['auth']['resend']['res']>(
				'/auth/register/resend',
				{ id },
			);
			return response.data;
		},
		getRegistrationStatus: async (id: string) => {
			const response = await apiClient.get<Types['api']['auth']['status']['res']>(
				`/auth/register/status/${id}`,
			);
			return response.data;
		},
		verify: async (token: string) => {
			const response = await apiClient.post<Types['api']['auth']['verify']['res']>(
				'/auth/verify',
				{ token },
			);
			return response.data;
		},
		forgot: async (email: string) => {
			const response = await apiClient.post<Types['api']['auth']['forgot']['res']>(
				'/auth/forgot',
				{ email },
			);
			return response.data;
		},
		reset: async (data: Types['api']['auth']['reset']['req']) => {
			const response = await apiClient.post<Types['api']['auth']['reset']['res']>(
				'/auth/reset',
				data,
			);
			return response.data;
		},
		changePassword: async (data: Types['api']['auth']['changePassword']['req']) => {
			const response = await apiClient.put<Types['api']['auth']['changePassword']['res']>(
				'/users/me/password',
				data,
			);
			return response.data;
		},
		changeUserName: async (data: Types['api']['auth']['changeUserName']['req']) => {
			const response = await apiClient.put<Types['api']['auth']['changeUserName']['res']>(
				'/users/me/username',
				data,
			);
			return response.data;
		},
		changeEmail: async (data: Types['api']['auth']['changeEmail']['req']) => {
			const response = await apiClient.post<Types['api']['auth']['changeEmail']['res']>(
				'/users/me/email',
				data,
			);
			return response.data;
		},
		confirmEmail: async (data: Types['api']['auth']['confirmEmail']['req']) => {
			const response = await apiClient.post<Types['api']['auth']['confirmEmail']['res']>(
				'/auth/email/confirm',
				data,
			);
			return response.data;
		},
		deleteAccount: async (password: string) => {
			const response = await apiClient.delete<Types['api']['auth']['deleteAccount']['res']>(
				'/users/me',
				{ data: { password } },
			);
			return response.data;
		},
		logout: async () => {
			const response =
				await apiClient.post<Types['api']['auth']['logout']['res']>('/auth/logout');
			return response.data;
		},
		login: async (data: Types['api']['auth']['login']['req']) => {
			const response = await apiClient.post<Types['api']['auth']['login']['res']>(
				'/auth/login',
				data,
			);
			return response.data;
		},
	},

	vectors: {
		search: async (data: Types['api']['vectors']['search']['req']) => {
			const response = await apiClient.post<Types['api']['vectors']['search']['res']>(
				'/vectors/search',
				data,
			);
			return response.data;
		},
	},
	follows: {
		follow: async (userName: string) => {
			const response = await apiClient.put<Types['api']['follows']['follow']['res']>(
				`/users/${encodeURIComponent(userName)}/follow`,
			);
			return response.data;
		},
		unfollow: async (userName: string) => {
			const response = await apiClient.delete<Types['api']['follows']['unfollow']['res']>(
				`/users/${encodeURIComponent(userName)}/follow`,
			);
			return response.data;
		},
		block: async (userName: string) => {
			const response = await apiClient.put<Types['api']['follows']['block']['res']>(
				`/users/${encodeURIComponent(userName)}/block`,
			);
			return response.data;
		},
		unblock: async (userName: string) => {
			const response = await apiClient.delete<Types['api']['follows']['unblock']['res']>(
				`/users/${encodeURIComponent(userName)}/block`,
			);
			return response.data;
		},
		mute: async (userName: string) => {
			const response = await apiClient.put<Types['api']['follows']['mute']['res']>(
				`/users/${encodeURIComponent(userName)}/mute`,
			);
			return response.data;
		},
		unmute: async (userName: string) => {
			const response = await apiClient.delete<Types['api']['follows']['unmute']['res']>(
				`/users/${encodeURIComponent(userName)}/mute`,
			);
			return response.data;
		},
		blocks: async () => {
			const response =
				await apiClient.get<Types['api']['follows']['blocks']['res']>('/users/me/blocks');
			return response.data;
		},
		stats: async (userName: string) => {
			const response = await apiClient.get<Types['api']['follows']['stats']['res']>(
				`/users/${encodeURIComponent(userName)}/follow-stats`,
			);
			return response.data;
		},
	},

	notifications: {
		list: async () => {
			const response =
				await apiClient.get<Types['api']['notifications']['list']['res']>('/notifications');
			return response.data;
		},
		readAll: async (ids?: string[]) => {
			const response = await apiClient.post<Types['api']['notifications']['readAll']['res']>(
				'/notifications/read',
				ids ? { ids } : {},
			);
			return response.data;
		},
	},

	messages: {
		list: async () => {
			const response =
				await apiClient.get<Types['api']['messages']['list']['res']>('/messages');
			return response.data;
		},
		thread: async (userName: string, cursor?: string) => {
			const response = await apiClient.get<Types['api']['messages']['thread']['res']>(
				`/messages/with/${encodeURIComponent(userName)}`,
				{ params: { cursor } },
			);
			return response.data;
		},
		send: async (userName: string, content: string) => {
			const response = await apiClient.post<Types['api']['messages']['send']['res']>(
				`/messages/with/${encodeURIComponent(userName)}`,
				{ content },
			);
			return response.data;
		},
		read: async (userName: string) => {
			const response = await apiClient.post<Types['api']['messages']['read']['res']>(
				`/messages/with/${encodeURIComponent(userName)}/read`,
			);
			return response.data;
		},
		edit: async (id: string, content: string) => {
			const response = await apiClient.put<Types['api']['messages']['edit']['res']>(
				`/messages/${id}`,
				{ content },
			);
			return response.data;
		},
		remove: async (id: string) => {
			const response = await apiClient.delete<Types['api']['messages']['remove']['res']>(
				`/messages/${id}`,
			);
			return response.data;
		},
		delivered: async (messageIDs: string[]) => {
			const response = await apiClient.post<Types['api']['messages']['delivered']['res']>(
				'/messages/delivered',
				{ messageIDs },
			);
			return response.data;
		},
		typing: async (userName: string) => {
			const response = await apiClient.post<Types['api']['messages']['typing']['res']>(
				`/messages/with/${encodeURIComponent(userName)}/typing`,
			);
			return response.data;
		},
		search: async (query: string) => {
			const response = await apiClient.get<Types['api']['messages']['search']['res']>(
				'/messages/search',
				{ params: { q: query } },
			);
			return response.data;
		},
		report: async (id: string, reason?: string) => {
			const response = await apiClient.post<Types['api']['messages']['report']['res']>(
				`/messages/${id}/report`,
				{ reason },
			);
			return response.data;
		},
	},

	admin: {
		messageReports: async () => {
			const response = await apiClient.get<Types['api']['admin']['messageReports']['res']>(
				'/users/admin/message-reports',
			);
			return response.data;
		},
		closeMessageReport: async (id: string) => {
			const response = await apiClient.delete<
				Types['api']['admin']['closeMessageReport']['res']
			>(`/users/admin/message-reports/${id}`);
			return response.data;
		},
		replicas: async () => {
			const response =
				await apiClient.get<Types['api']['admin']['replicas']['res']>(
					'/users/admin/replicas',
				);
			return response.data;
		},
		metrics: async () => {
			const response =
				await apiClient.get<Types['api']['admin']['metrics']['res']>(
					'/users/admin/metrics',
				);
			return response.data;
		},
		users: async (query?: string, banned?: boolean) => {
			const response = await apiClient.get<Types['api']['admin']['users']['res']>(
				'/users/admin/users',
				{ params: { query: query || undefined, banned: banned || undefined } },
			);
			return response.data;
		},
		ban: async (userName: string, reason?: string) => {
			const response = await apiClient.post<Types['api']['admin']['ban']['res']>(
				`/users/admin/users/${encodeURIComponent(userName)}/ban`,
				{ reason: reason || undefined },
			);
			return response.data;
		},
		unban: async (userName: string) => {
			const response = await apiClient.delete<Types['api']['admin']['unban']['res']>(
				`/users/admin/users/${encodeURIComponent(userName)}/ban`,
			);
			return response.data;
		},
	},

	users: {
		setRoles: async (
			userName: string,
			roles: Types['api']['users']['setRoles']['req']['roles'],
		) => {
			const response = await apiClient.put<Types['api']['users']['setRoles']['res']>(
				`/users/${encodeURIComponent(userName)}/roles`,
				{ roles },
			);
			return response.data;
		},
		getMe: async () => {
			const response = await apiClient.get<Types['api']['auth']['user']['res']>('/users/me');
			return response.data;
		},
		search: async (
			query: string,
			/** `hints`: suggestions while typing, which leave out accounts under a penalty. */
			options?: { match?: 'prefix' | 'contains'; limit?: number; hints?: boolean },
		) => {
			const response = await apiClient.get<Types['api']['users']['search']['res']>(
				`/users/search/${encodeURIComponent(query)}`,
				{ params: options },
			);
			return response.data;
		},
		getByUsername: async (userName: string) => {
			const response = await apiClient.get<Types['api']['auth']['user']['res']>(
				`/users/${encodeURIComponent(userName)}`,
			);
			return response.data;
		},
	},

	profile: {
		update: async (profile: Types['api']['profile']['update']['req']) => {
			const response = await apiClient.put<Types['api']['profile']['update']['res']>(
				'/users/me/profile',
				profile,
			);
			return response.data;
		},
	},

	settings: {
		get: async () => {
			const response =
				await apiClient.get<Types['api']['settings']['get']['res']>('/users/me/settings');
			return response.data;
		},
		save: async (settings: UserSettings) => {
			const response = await apiClient.put<Types['api']['settings']['put']['res']>(
				'/users/me/settings',
				settings,
			);
			return response.data;
		},
	},

	posts: {
		create: async (data: Types['api']['posts']['create']['req']) => {
			const response = await apiClient.post<Types['api']['posts']['create']['res']>(
				'/posts',
				data,
			);
			return response.data;
		},
		batch: async (ids: string[]) => {
			const response = await apiClient.post<Types['api']['posts']['batch']['res']>(
				'/posts/batch',
				{ ids },
			);
			return response.data;
		},
		getFeed: async (limit = 20, cursor?: string, scope?: 'all' | 'following') => {
			const response = await apiClient.get<Types['api']['posts']['feed']['res']>(
				'/posts/feed',
				{ params: { limit, cursor, scope } },
			);
			return response.data;
		},
		getById: async (id: string) => {
			const response = await apiClient.get<Types['api']['posts']['getOne']['res']>(
				`/posts/${id}`,
			);
			return response.data;
		},
		getByAuthor: async (
			authorId: string,
			kind: 'posts' | 'replies' = 'posts',
			cursor?: string,
		) => {
			const response = await apiClient.get<Types['api']['posts']['byUser']['res']>(
				`/posts/user/${authorId}`,
				{ params: { kind, cursor } },
			);
			return response.data;
		},
		repost: async (postID: string) => {
			const response = await apiClient.put<Types['api']['posts']['repost']['res']>(
				`/posts/${postID}/repost`,
			);
			return response.data;
		},
		unrepost: async (postID: string) => {
			const response = await apiClient.delete<Types['api']['posts']['unrepost']['res']>(
				`/posts/${postID}/repost`,
			);
			return response.data;
		},
		reposts: async (userID: string, cursor?: string) => {
			const response = await apiClient.get<Types['api']['posts']['reposts']['res']>(
				`/posts/reposts/${userID}`,
				{ params: { cursor } },
			);
			return response.data;
		},
		search: async (q: string, cursor?: string) => {
			const response = await apiClient.get<Types['api']['posts']['search']['res']>(
				'/posts/search',
				{ params: { q, cursor } },
			);
			return response.data;
		},
		tags: async (q: string, match?: 'prefix' | 'contains', limit?: number) => {
			const response = await apiClient.get<Types['api']['posts']['tags']['res']>(
				'/posts/tags',
				{ params: { q, match, limit } },
			);
			return response.data;
		},
		getByHashtag: async (tag: string, cursor?: string) => {
			const response = await apiClient.get<Types['api']['posts']['byHashtag']['res']>(
				`/posts/hashtag/${encodeURIComponent(tag)}`,
				{ params: { cursor } },
			);
			return response.data;
		},
		getReplies: async (postID: string, cursor?: string) => {
			const response = await apiClient.get<Types['api']['posts']['replies']['res']>(
				`/posts/${postID}/replies`,
				{ params: { cursor } },
			);
			return response.data;
		},
		trending: async (limit?: number) => {
			const response = await apiClient.get<Types['api']['posts']['trending']['res']>(
				'/posts/trending',
				{ params: { limit } },
			);
			return response.data;
		},
		like: async (postID: string) => {
			const response = await apiClient.put<Types['api']['posts']['like']['res']>(
				`/posts/${postID}/like`,
			);
			return response.data;
		},
		unlike: async (postID: string) => {
			const response = await apiClient.delete<Types['api']['posts']['unlike']['res']>(
				`/posts/${postID}/like`,
			);
			return response.data;
		},
		bookmark: async (postID: string) => {
			const response = await apiClient.put<Types['api']['posts']['bookmark']['res']>(
				`/posts/${postID}/bookmark`,
			);
			return response.data;
		},
		unbookmark: async (postID: string) => {
			const response = await apiClient.delete<Types['api']['posts']['unbookmark']['res']>(
				`/posts/${postID}/bookmark`,
			);
			return response.data;
		},
		bookmarks: async (cursor?: string) => {
			const response = await apiClient.get<Types['api']['posts']['bookmarks']['res']>(
				'/posts/bookmarks',
				{ params: { cursor } },
			);
			return response.data;
		},
		view: async (postID: string) => {
			const response = await apiClient.post<Types['api']['posts']['view']['res']>(
				`/posts/${postID}/view`,
			);
			return response.data;
		},
		metrics: async () => {
			const response =
				await apiClient.get<Types['api']['posts']['metrics']['res']>(
					'/posts/admin/metrics',
				);
			return response.data;
		},
		moderate: async (postID: string, reason?: string) => {
			const response = await apiClient.delete<Types['api']['posts']['moderate']['res']>(
				`/posts/${postID}/moderation`,
				{ data: { reason: reason || undefined } },
			);
			return response.data;
		},
		report: async (postID: string, data: Types['api']['posts']['report']['req']) => {
			const response = await apiClient.post<Types['api']['posts']['report']['res']>(
				`/posts/${postID}/report`,
				data,
			);
			return response.data;
		},
		reports: async () => {
			const response =
				await apiClient.get<Types['api']['posts']['reports']['res']>(
					'/posts/admin/reports',
				);
			return response.data;
		},
		audit: async (postID: string) => {
			const response = await apiClient.post<Types['api']['posts']['audit']['res']>(
				`/posts/${postID}/audit`,
			);
			return response.data;
		},
		dismissReports: async (postID: string) => {
			const response = await apiClient.post<Types['api']['posts']['dismissReports']['res']>(
				`/posts/admin/reports/${postID}/dismiss`,
			);
			return response.data;
		},
		violations: async () => {
			const response =
				await apiClient.get<Types['api']['posts']['violations']['res']>(
					'/posts/admin/violations',
				);
			return response.data;
		},
		cancelViolation: async (id: string) => {
			const response = await apiClient.delete<
				Types['api']['posts']['cancelViolation']['res']
			>(`/posts/admin/violations/${id}`);
			return response.data;
		},
		moderationList: async () => {
			const response =
				await apiClient.get<Types['api']['posts']['moderationList']['res']>(
					'/posts/moderation/list',
				);
			return response.data;
		},
		remove: async (postID: string) => {
			const response = await apiClient.delete<Types['api']['posts']['remove']['res']>(
				`/posts/${postID}`,
			);
			return response.data;
		},
		update: async (postID: string, data: Types['api']['posts']['update']['req']) => {
			const response = await apiClient.patch<Types['api']['posts']['update']['res']>(
				`/posts/${postID}`,
				data,
			);
			return response.data;
		},
	},

	media: {
		upload: async (file: File) => {
			const formData = new FormData();
			formData.append('file', file);

			const response = await apiClient.post<Types['api']['media']['upload']['res']>(
				'/media/upload',
				formData,
				{
					headers: {
						// eslint-disable-next-line @typescript-eslint/naming-convention
						'Content-Type': 'multipart/form-data',
					},
				},
			);
			return response.data;
		},
	},
};
