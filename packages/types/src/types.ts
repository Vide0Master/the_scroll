export * from './textEntities';

export interface BaseErrorResponse {
	code: string;
	description: string;
}

export interface PostEntity {
	id: string;
	authorId: string;
	content: string;
	mediaUrls: string[];
	createdAt: string;
	updatedAt: string;
}

export interface MediaEntity {
	id: string;
	url: string;
	filename: string;
	mimetype: string;
	size: number;
}

export type MailStatus = 'PENDING' | 'SENT' | 'FAILED' | 'CONFIRMED';

// Shared limits for posts and their media, enforced by post-service, media-service and the
// frontend (client-side checks are a UX convenience; the servers are the real enforcement).
export const POST_CONTENT_MAX_LENGTH = 2000;
export const POST_MEDIA_MAX_FILES = 12;
export const MEDIA_MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024;
/** A post names at most this many topics; their weights are a distribution (sum 1). */
export const POST_TOPICS_MAX = 5;
/** One image's optional description (alt text), by position in `media`/`mediaUrls`. */
export const MEDIA_ALT_MAX_LENGTH = 300;

/** Computed on the author's device. The server checks its shape and stores it, nothing more. */
export interface PostEmbedding {
	modelID: string;
	/** Unit length (L2 norm 1), so a vector cannot look closer to everyone by being scaled up. */
	vector: number[];
}

/** One topic of a post and how strongly it applies; all weights of a post sum to 1. */
export interface PostTopic {
	tag: string;
	weight: number;
}

export interface ThemeColors {
	background: string;
	panel: string;
	text: string;
	accent: string;
	border: string;
}

export interface CustomTheme {
	id: string;
	name: string;
	colors: ThemeColors;
}

export interface UserSettings {
	themeId: string;
	customThemes: CustomTheme[];
}

export const PROFILE_VISIBLE_NAME_MAX_LENGTH = 50;

/** What a stored file is used for; `refID` is the id of the post or the user. */
export type MediaUsageKind = 'post' | 'avatar' | 'banner';

/** The complete list of files one entity uses right now (an empty list releases them all). */
export interface MediaUsageSet {
	kind: MediaUsageKind;
	refID: string;
	urls: string[];
}

/** Sent by post-service / user-service to media-service on every write that changes media. */
export interface MediaUsageRequest {
	/** The session user doing the write; files uploaded by someone else can't be attached. */
	ownerID: string;
	usages: MediaUsageSet[];
}

export interface BannerGradient {
	from: string;
	to: string;
}

/** What other people see of an account; the server only stores and validates these fields. */
export interface AuthorProfile {
	userID: string;
	userName: string;
	visibleName: string | null;
	avatarUrl: string | null;
	/** The platform's own account ("The Scroll"): nobody can write to, follow or ban it. */
	isSystem?: boolean;
}

/**
 * Roles an account can hold, any number at once; an account with none is a regular user and has
 * no badge. Mirrored by the `Role` enum in user-service's Prisma schema.
 */
export const USER_ROLES = ['ADMIN', 'MODERATOR'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export interface UserProfile extends AuthorProfile {
	roles: UserRole[];
	/** The account is blocked: it cannot log in, post or register again with its email. */
	isBanned: boolean;
	bannerUrl: string | null;
	bannerGradient: BannerGradient | null;
	createdAt: Date;
}

/** Full replacement of the editable profile fields; `null` clears a field. */
export interface ProfileUpdate {
	visibleName: string | null;
	avatarUrl: string | null;
	bannerUrl: string | null;
	bannerGradient: BannerGradient | null;
}

/** The post a reply answers: enough to write "replying to @author" and link to it. */
export interface ReplyContext {
	postID: string;
	/** The answered post was deleted; its author is not disclosed then. */
	isDeleted: boolean;
	author: AuthorProfile | null;
}

export interface FeedPost {
	postID: string;
	/** Empty for a deleted post: its author is not disclosed. */
	authorID: string;
	author?: AuthorProfile | null;
	content: string;
	media: string[];
	/** Description of each file in `media`, same length and order; empty string when none. */
	mediaAlts: string[];
	/** Set when this post is a reply. */
	parentPostID: string | null;
	replyTo: ReplyContext | null;
	/** Direct replies to this post. */
	replyCount: number;
	/** Usernames mentioned in `content` that belong to real accounts; only these become links. */
	mentions: string[];
	/**
	 * Set only by the client, on posts that its own vector search found for the "For you" feed;
	 * the server never sends it.
	 */
	vectorMatch?: boolean;
	/** Written name -> current name, only for mentioned accounts renamed since the post was saved. */
	mentionRenames: Record<string, string>;
	/** Topic distribution the author's device computed; empty when the post has none. */
	topics: PostTopic[];
	likeCount: number;
	/** The viewer liked it; always false without a session. */
	likedByMe: boolean;
	/** The viewer saved it (private); always false without a session. */
	bookmarkedByMe: boolean;
	repostCount: number;
	/** The viewer reposted it; always false without a session. */
	repostedByMe: boolean;
	/** Distinct signed-in accounts that saw it (not the author). */
	viewCount: number;
	/** Deleted: `content` is empty and `media` has no files. */
	isDeleted: boolean;
	/** The deletion was done by a moderator, not by the author. */
	removedByModerator: boolean;
	createdAt: string;
}

/** Why a post is reported; mirrored (uppercase) by `ReportReason` in post-service's schema. */
export const REPORT_REASONS = [
	'spam',
	'abuse',
	'harassment',
	'illegal',
	'other',
	'off_topic',
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
export const REPORT_NOTE_MAX_LENGTH = 500;

/** A post with open reports, as the moderators' queue lists it. Who reported is never included. */
export interface ReportedPost {
	post: FeedPost;
	/** Open reports on it. */
	count: number;
	reasons: Partial<Record<ReportReason, number>>;
	/** Some of the notes reporters added (newest first). */
	notes: string[];
	lastReportedAt: string;
}

/** One row of the vector violation ledger, as the moderators see it. */
export interface ViolationItem {
	id: string;
	authorID: string;
	postID: string;
	/** AUTO: the vector failed the check at post time. AUDIT: a moderator's audit found a mismatch. */
	source: 'AUTO' | 'AUDIT';
	cosine: number | null;
	createdAt: string;
	/** Set when a moderator withdrew it: it stays listed but no longer counts. */
	cancelledAt: string | null;
	author?: { userName: string; visibleName: string | null };
}

/** Days of activity that count towards trends and popularity. */
export const TREND_WINDOW_DAYS = 3;

/** A hashtag with the likes and replies its posts got inside the trend window. */
export interface TrendingTag {
	tag: string;
	score: number;
}

/** An account with the likes and replies its posts got inside the trend window. */
export interface TrendingUser {
	user: AuthorProfile;
	score: number;
}

/** Numbers for the admin panel; `posts` comes from post-service, `users` from user-service. */
export interface PostMetrics {
	posts: number;
	replies: number;
	deleted: number;
	likes: number;
	views: number;
	postsToday: number;
	likesToday: number;
	viewsToday: number;
	topTags: TrendingTag[];
	topPosts: { postID: string; views: number; likes: number }[];
}

export interface UserMetrics {
	users: number;
	banned: number;
	usersToday: number;
	follows: number;
}

/** One replica's own report (`GET /internal/status`): per-process counters, not shared ones. */
export interface ReplicaStatus {
	service: string;
	replica: string;
	uptimeSeconds: number;
	inFlight: number;
	requestsLastMinute: number;
	sseConnections: number;
	eventLoopLagMs: number;
	memoryMB: number;
}

/** What the admin Replicas page shows for one service: every replica found, or why one failed. */
export interface ServiceReplicas {
	service: string;
	replicas: ReplicaStatus[];
	/** Replica addresses that did not answer in time. */
	unreachable: string[];
}

export type NotificationType = 'FOLLOW' | 'REPLY' | 'MENTION' | 'LIKE' | 'REPOST';

/** Longest direct message, in characters. */
export const MESSAGE_MAX_LENGTH = 2000;

/** Names kept for the platform's own account; nobody can register or rename to them. */
const RESERVED_USER_NAMES = ['thescroll'];

/**
 * Whether a username is reserved, or only differs from a reserved one by case or by `_`, `-` and
 * `.` ("The_Scroll"), which would pass for the platform's account.
 */
export function isReservedUserName(userName: string): boolean {
	return RESERVED_USER_NAMES.includes(userName.toLowerCase().replace(/[_.-]/g, ''));
}

/** An account may change its name, and its email, once per this many days. */
export const NAME_CHANGE_INTERVAL_DAYS = 30;

/** One direct message; `isRead` is whether the other person opened it. */
export interface DirectMessage {
	id: string;
	senderID: string;
	content: string;
	createdAt: string;
	/** The other person's client received it; always true once read. */
	isDelivered: boolean;
	isRead: boolean;
	/** When the author last changed the text, if ever. */
	editedAt?: string;
	/** Sent by the platform account. */
	isSystem?: boolean;
}

/** Shortest and longest reason on a message report. */
export const MESSAGE_REPORT_REASON_MAX_LENGTH = 500;

/** Live events other than a new message, sent over the same stream to both people of a thread. */
export type MessageEvent =
	| { event: 'edited'; withUserID: string; message: DirectMessage }
	| { event: 'deleted'; withUserID: string; messageID: string }
	| { event: 'delivered'; withUserID: string; messageIDs: string[] }
	| { event: 'typing'; from: AuthorProfile };

/** A hit of the search over one's own conversations. */
export interface MessageSearchHit {
	with: AuthorProfile;
	message: DirectMessage;
}

/** A report on a message, as moderators see it: the copy taken at the time, not the live thread. */
export interface MessageReportItem {
	id: string;
	createdAt: string;
	reporter: AuthorProfile;
	reported: AuthorProfile | null;
	reason?: string;
	content: string;
	context: { senderID: string; content: string; createdAt: string }[];
}

/** One row of the inbox: who, the newest message, and how many of theirs are unread. */
export interface ConversationSummary {
	with: AuthorProfile;
	lastMessage: DirectMessage;
	unreadCount: number;
}

/** One entry of a user's notification list. `postID` is the reply or the post that mentions them. */
export interface NotificationItem {
	id: string;
	type: NotificationType;
	actor: AuthorProfile | null;
	postID: string | null;
	createdAt: string;
	isRead: boolean;
}

/** A hashtag with the number of posts that carry it. */
export interface SearchTag {
	tag: string;
	count: number;
}

export const SEARCH_QUERY_MAX_LENGTH = 100;

export interface FollowStats {
	followerCount: number;
	followingCount: number;
	/** Whether the viewer follows this account (false for guests). */
	isFollowing: boolean;
	/** The viewer blocked this account / this account blocked the viewer / the viewer muted it. */
	isBlockedByMe: boolean;
	hasBlockedMe: boolean;
	isMutedByMe: boolean;
}

/** An account as the admin panel lists it; `email` is only sent to admins. */
export interface AdminUser extends AuthorProfile {
	roles: UserRole[];
	isBanned: boolean;
	banReason: string | null;
	bannedAt: string | null;
	email?: string;
	createdAt: string;
}

export const BAN_REASON_MAX_LENGTH = 300;

export interface Types {
	api: {
		auth: {
			checkAvailable: {
				req: { email?: string; username?: string };
				res: {
					emailAvailable?: boolean;
					/** The email belongs to a blocked account and can never register again. */
					emailBlocked?: boolean;
					usernameAvailable?: boolean;
					errorDetails?: BaseErrorResponse;
				};
			};
			register: {
				req: { email: string; username: string; password: string; replacesID?: string };
				res: {
					success: boolean;
					pendingID?: string;
					status?: MailStatus;
					error?: string;
					errorDetails?: BaseErrorResponse;
				};
			};
			resend: {
				req: { id: string };
				res: {
					success: boolean;
					status?: MailStatus;
					retryAfter?: number;
					errorDetails?: BaseErrorResponse;
				};
			};
			status: {
				req: { id: string };
				res: {
					success: boolean;
					status?: MailStatus;
					retryAfter?: number;
					error?: string;
					errorDetails?: BaseErrorResponse;
				};
			};
			verify: {
				req: { token: string };
				res: { success: boolean; errorDetails?: BaseErrorResponse };
			};
			login: {
				req: { loginName: string; password: string };
				res: {
					success: boolean;
					/** With `tooManyAttempts`: seconds after which the window is over at the latest. */
					retryAfter?: number;
					errorDetails?: BaseErrorResponse;
				};
			};
			logout: {
				req: Record<string, never>;
				res: { success: boolean; errorDetails?: BaseErrorResponse };
			};
			/** Always answers success for a well-formed email, whether or not an account has it. */
			forgot: {
				req: { email: string };
				res: { success: boolean; retryAfter?: number; errorDetails?: BaseErrorResponse };
			};
			reset: {
				req: { token: string; password: string };
				res: { success: boolean; retryAfter?: number; errorDetails?: BaseErrorResponse };
			};
			/** Irreversible: asks for the password again. */
			deleteAccount: {
				req: { password: string };
				res: { success: boolean; retryAfter?: number; errorDetails?: BaseErrorResponse };
			};
			changePassword: {
				req: { currentPassword: string; newPassword: string };
				res: { success: boolean; retryAfter?: number; errorDetails?: BaseErrorResponse };
			};
			changeUserName: {
				req: { userName: string; password: string };
				res: { success: boolean; retryAfter?: number; errorDetails?: BaseErrorResponse };
			};
			changeEmail: {
				req: { email: string; password: string };
				res: { success: boolean; retryAfter?: number; errorDetails?: BaseErrorResponse };
			};
			confirmEmail: {
				req: { token: string };
				res: { success: boolean; errorDetails?: BaseErrorResponse };
			};
			user: {
				req: { userName: string };
				res: {
					userData?: UserProfile;
					errorDetails?: BaseErrorResponse;
				};
			};
		};
		vectors: {
			/** Posts nearest to a vector, as pointers; what they mean is up to the client. */
			search: {
				req: { modelID: string; vector: number[]; limit?: number };
				res: {
					success: boolean;
					candidates?: { postID: string; score: number }[];
					errorDetails?: BaseErrorResponse;
				};
			};
		};
		posts: {
			create: {
				/** With `parentPostID` the new post is a reply to that post. */
				req: {
					content: string;
					mediaUrls?: string[];
					mediaAlts?: string[];
					parentPostID?: string;
					embedding?: PostEmbedding;
					topics?: PostTopic[];
				};
				res: { success: boolean; post?: FeedPost; errorDetails?: BaseErrorResponse };
			};
			update: {
				req: {
					content: string;
					mediaUrls?: string[];
					mediaAlts?: string[];
					embedding?: PostEmbedding;
					topics?: PostTopic[];
				};
				res: { success: boolean; post?: FeedPost; errorDetails?: BaseErrorResponse };
			};
			/** Flags someone else's post to the moderators; asking twice is the same as once. */
			report: {
				req: { reason: ReportReason; note?: string };
				res: { success: boolean; retryAfter?: number; errorDetails?: BaseErrorResponse };
			};
			/** Moderators and admins: posts with open reports, most reported first. */
			reports: {
				req: Record<string, never>;
				res: {
					success: boolean;
					reports?: ReportedPost[];
					errorDetails?: BaseErrorResponse;
				};
			};
			/** Moderators and admins: closes the open reports of a post without removing it. */
			dismissReports: {
				req: { postID: string };
				res: { success: boolean; errorDetails?: BaseErrorResponse };
			};
			/** Turns pointers (ids from a similarity search) into live posts, in the order given. */
			batch: {
				req: { ids: string[] };
				res: { success: boolean; posts?: FeedPost[]; errorDetails?: BaseErrorResponse };
			};
			remove: {
				req: { postID: string };
				res: { success: boolean; errorDetails?: BaseErrorResponse };
			};
			/** Moderators and admins: deletes any post; the reason is kept for the record only. */
			moderate: {
				req: { postID: string; reason?: string };
				res: { success: boolean; errorDetails?: BaseErrorResponse };
			};
			/** Moderators and admins: latest posts, removed ones included. */
			moderationList: {
				req: { limit?: number };
				res: { posts: FeedPost[]; errorDetails?: BaseErrorResponse };
			};
			/** Posts containing every word of `q`; a `#tag` word must be a hashtag of the post. Newest first. */
			search: {
				req: { q: string; limit?: number; cursor?: string };
				res: { posts: FeedPost[]; nextCursor?: string; errorDetails?: BaseErrorResponse };
			};
			/** Hashtags and accounts whose posts got the most likes and replies lately. */
			trending: {
				req: { limit?: number };
				res: {
					tags: TrendingTag[];
					users: TrendingUser[];
					errorDetails?: BaseErrorResponse;
				};
			};
			like: {
				req: { postID: string };
				res: { success: boolean; likeCount?: number; errorDetails?: BaseErrorResponse };
			};
			unlike: {
				req: { postID: string };
				res: { success: boolean; likeCount?: number; errorDetails?: BaseErrorResponse };
			};
			/** Private "save for later"; both calls are idempotent. */
			bookmark: {
				req: { postID: string };
				res: { success: boolean; errorDetails?: BaseErrorResponse };
			};
			unbookmark: {
				req: { postID: string };
				res: { success: boolean; errorDetails?: BaseErrorResponse };
			};
			/** Shares someone else's post on the session account's profile; idempotent. */
			repost: {
				req: { postID: string };
				res: { success: boolean; repostCount?: number; errorDetails?: BaseErrorResponse };
			};
			unrepost: {
				req: { postID: string };
				res: { success: boolean; repostCount?: number; errorDetails?: BaseErrorResponse };
			};
			/** Posts an account reposted, newest post first. */
			reposts: {
				req: { authorID: string; cursor?: string };
				res: {
					success: boolean;
					posts?: FeedPost[];
					nextCursor?: string;
					errorDetails?: BaseErrorResponse;
				};
			};
			/** The session account's saved posts, newest post first, paged by `cursor`. */
			bookmarks: {
				req: { cursor?: string };
				res: {
					success: boolean;
					posts?: FeedPost[];
					nextCursor?: string;
					errorDetails?: BaseErrorResponse;
				};
			};
			/** Records that the session account saw the post (idempotent). */
			view: {
				req: { postID: string };
				res: { success: boolean; errorDetails?: BaseErrorResponse };
			};
			metrics: {
				req: Record<string, never>;
				res: { metrics: PostMetrics; errorDetails?: BaseErrorResponse };
			};
			/** Hashtags matching `q` (start of the tag by default), most used first. */
			tags: {
				req: { q: string; match?: 'prefix' | 'contains'; limit?: number };
				res: { tags: SearchTag[]; errorDetails?: BaseErrorResponse };
			};
			byHashtag: {
				req: { tag: string; limit?: number; cursor?: string };
				res: { posts: FeedPost[]; nextCursor?: string; errorDetails?: BaseErrorResponse };
			};
			/** Moderators and admins: the violation ledger, newest first (the last 100), withdrawn ones included. */
			violations: {
				res: {
					success: boolean;
					violations?: ViolationItem[];
					errorDetails?: BaseErrorResponse;
				};
			};
			/** Moderators and admins: withdraws a violation; it stays in the ledger and stops counting. */
			cancelViolation: {
				res: { success: boolean; errorDetails?: BaseErrorResponse };
			};
			/** A moderator audits a post's stored vector against its text; a mismatch is a violation. */
			audit: {
				res: {
					success: boolean;
					result?: 'match' | 'mismatch' | 'unverifiable';
					cosine?: number;
					isNewViolation?: boolean;
					level?: number;
					errorDetails?: BaseErrorResponse;
				};
			};
			getOne: {
				req: { id: string };
				res: {
					success: boolean;
					post?: FeedPost;
					/** The chain of posts this one answers, the thread's first post first. */
					ancestors?: FeedPost[];
					errorDetails?: BaseErrorResponse;
				};
			};
			replies: {
				req: { postID: string; limit?: number; cursor?: string };
				res: { posts: FeedPost[]; nextCursor?: string; errorDetails?: BaseErrorResponse };
			};
			feed: {
				/** `nextCursor` (when more exist) goes back as `cursor` for the next page. `following` (login required) lists only accounts the viewer follows. */
				req: { limit?: number; cursor?: string; scope?: 'all' | 'following' };
				res: { posts: FeedPost[]; nextCursor?: string; errorDetails?: BaseErrorResponse };
			};
			byUser: {
				/** `posts` (default) lists an author's own posts, `replies` their replies. */
				req: {
					authorId: string;
					kind?: 'posts' | 'replies';
					limit?: number;
					cursor?: string;
				};
				res: { posts: FeedPost[]; nextCursor?: string; errorDetails?: BaseErrorResponse };
			};
		};
		follows: {
			follow: { res: { success: boolean; errorDetails?: BaseErrorResponse } };
			unfollow: { res: { success: boolean; errorDetails?: BaseErrorResponse } };
			block: { res: { success: boolean; errorDetails?: BaseErrorResponse } };
			unblock: { res: { success: boolean; errorDetails?: BaseErrorResponse } };
			mute: { res: { success: boolean; errorDetails?: BaseErrorResponse } };
			unmute: { res: { success: boolean; errorDetails?: BaseErrorResponse } };
			/** The accounts the viewer blocked and muted, for the lists in Settings. */
			blocks: {
				res: {
					success: boolean;
					blocked?: AuthorProfile[];
					muted?: AuthorProfile[];
					errorDetails?: BaseErrorResponse;
				};
			};
			stats: {
				res: { success: boolean; stats?: FollowStats; errorDetails?: BaseErrorResponse };
			};
		};
		notifications: {
			list: {
				res: {
					notifications: NotificationItem[];
					unreadCount: number;
					errorDetails?: BaseErrorResponse;
				};
			};
			/** Without `ids` everything is marked read; with them only those notifications. */
			readAll: {
				req: { ids?: string[] };
				res: { success: boolean; unreadCount?: number; errorDetails?: BaseErrorResponse };
			};
		};
		messages: {
			list: {
				res: {
					success: boolean;
					conversations?: ConversationSummary[];
					unreadCount?: number;
					errorDetails?: BaseErrorResponse;
				};
			};
			/** The newest messages with one account, oldest first; `cursor` pages further back. */
			thread: {
				req: { cursor?: string };
				res: {
					success: boolean;
					with?: AuthorProfile;
					messages?: DirectMessage[];
					nextCursor?: string;
					errorDetails?: BaseErrorResponse;
				};
			};
			send: {
				req: { content: string };
				res: {
					success: boolean;
					message?: DirectMessage;
					retryAfter?: number;
					errorDetails?: BaseErrorResponse;
				};
			};
			/** Marks everything the other person sent in this thread as read. */
			read: {
				res: { success: boolean; unreadCount?: number; errorDetails?: BaseErrorResponse };
			};
			/** The author changes the text of one of their own messages. */
			edit: {
				req: { content: string };
				res: {
					success: boolean;
					message?: DirectMessage;
					errorDetails?: BaseErrorResponse;
				};
			};
			/** The author deletes a message for both people. */
			remove: {
				res: { success: boolean; errorDetails?: BaseErrorResponse };
			};
			/** The recipient's client got these messages. */
			delivered: {
				req: { messageIDs: string[] };
				res: { success: boolean; errorDetails?: BaseErrorResponse };
			};
			/** The viewer is typing to this account; short-lived, never stored. */
			typing: {
				res: { success: boolean; errorDetails?: BaseErrorResponse };
			};
			/** Search over the viewer's own conversations. */
			search: {
				req: { query: string };
				res: {
					success: boolean;
					hits?: MessageSearchHit[];
					errorDetails?: BaseErrorResponse;
				};
			};
			/** The other person of the thread reports a message they received. */
			report: {
				req: { reason?: string };
				res: { success: boolean; errorDetails?: BaseErrorResponse };
			};
		};
		admin: {
			/** Moderators and admins: accounts by name (or email, for admins), optionally only blocked ones. */
			users: {
				req: { query?: string; banned?: boolean };
				res: { users: AdminUser[]; errorDetails?: BaseErrorResponse };
			};
			metrics: {
				req: Record<string, never>;
				res: { metrics: UserMetrics; errorDetails?: BaseErrorResponse };
			};
			/** Moderators and admins: reports on messages, newest first. */
			messageReports: {
				req: Record<string, never>;
				res: { reports: MessageReportItem[]; errorDetails?: BaseErrorResponse };
			};
			/** Closes a message report after it was looked at. */
			closeMessageReport: {
				req: { id: string };
				res: { success: boolean; errorDetails?: BaseErrorResponse };
			};
			/** Admins: load of every replica of every service, from their own `/internal/status`. */
			replicas: {
				req: Record<string, never>;
				res: { services: ServiceReplicas[]; errorDetails?: BaseErrorResponse };
			};
			/** Blocks an account: ends its sessions and bars its email from registering again. */
			ban: {
				req: { userName: string; reason?: string };
				res: { success: boolean; errorDetails?: BaseErrorResponse };
			};
			unban: {
				req: { userName: string };
				res: { success: boolean; errorDetails?: BaseErrorResponse };
			};
		};
		users: {
			/** Admin only: replaces the roles of an account (never one's own). */
			setRoles: {
				req: { roles: UserRole[] };
				res: { success: boolean; userData?: UserProfile; errorDetails?: BaseErrorResponse };
			};
			/** Accounts matching `query` in username or visible name (start of it by default), banned ones left out. */
			search: {
				req: { query: string; match?: 'prefix' | 'contains'; limit?: number };
				res: { users: UserProfile[]; errorDetails?: BaseErrorResponse };
			};
		};
		profile: {
			update: {
				req: ProfileUpdate;
				res: { success: boolean; userData?: UserProfile; errorDetails?: BaseErrorResponse };
			};
		};
		settings: {
			get: {
				res: {
					success: boolean;
					settings?: UserSettings;
					isStored?: boolean;
					errorDetails?: BaseErrorResponse;
				};
			};
			put: {
				req: UserSettings;
				res: {
					success: boolean;
					settings?: UserSettings;
					errorDetails?: BaseErrorResponse;
				};
			};
		};
		media: {
			upload: {
				res: { success: boolean; file?: MediaEntity; errorDetails?: BaseErrorResponse };
			};
		};
	};
}
