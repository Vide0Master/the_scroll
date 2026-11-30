import { createBrowserRouter, Navigate } from 'react-router-dom';
import AuthLayout from './layouts/auth/AuthLayout';
import Register from './layouts/auth/Register';
import Login from './layouts/auth/Login';
import Verify from './layouts/auth/Verify';
import Forgot from './layouts/auth/Forgot';
import ConfirmEmail from './layouts/auth/ConfirmEmail';
import Reset from './layouts/auth/Reset';
import MainLayout from './layouts/main/MainLayout';
import NotFound from './layouts/NotFound';
import Scroll from './layouts/main/Scroll';
import Settings from './layouts/main/settings/Settings';
import SettingsMenu from './layouts/main/settings/SettingsMenu';
import ProfileSettings from './layouts/main/settings/ProfileSettings';
import ThemeSettings from './layouts/main/settings/ThemeSettings';
import Profile from './layouts/main/profile/Profile';
import PostDetail from './layouts/main/post/PostDetail';
import Hashtag from './layouts/main/hashtag/Hashtag';
import Messages from './layouts/main/messages/Messages';
import Conversation from './layouts/main/messages/Conversation';
import Bookmarks from './layouts/main/bookmarks/Bookmarks';
import Admin from './layouts/main/admin/Admin';
import AdminMenu from './layouts/main/admin/AdminMenu';
import {
	AdminBanned,
	AdminMessageReportsPage,
	AdminMetricsPage,
	AdminReplicasPage,
	AdminPostsPage,
	AdminReportsPage,
	AdminViolationsPage,
	AdminUsersPage,
} from './layouts/main/admin/AdminSections';
import Notifications from './layouts/main/notifications/Notifications';
import NotificationSettings from './layouts/main/settings/NotificationSettings';
import AccountSettings from './layouts/main/settings/AccountSettings';
import BlockedSettings from './layouts/main/settings/BlockedSettings';
import InterestsSettings from './layouts/main/settings/InterestsSettings';
import Search from './layouts/main/search/Search';
import Bench from './layouts/Bench';

export const router = createBrowserRouter([
	{
		path: '/',
		element: <MainLayout />,
		children: [
			{ index: true, element: <Scroll /> },
			{
				path: '/settings',
				element: <Settings />,
				children: [
					{ index: true, element: <SettingsMenu /> },
					{ path: 'profile', element: <ProfileSettings /> },
					{ path: 'theme', element: <ThemeSettings /> },
					{ path: 'notifications', element: <NotificationSettings /> },
					{ path: 'account', element: <AccountSettings /> },
					{ path: 'blocked', element: <BlockedSettings /> },
					{ path: 'interests', element: <InterestsSettings /> },
				],
			},
			{ path: '/u/:userName', element: <Profile /> },
			{ path: '/post/:postID', element: <PostDetail /> },
			{ path: '/hashtag/:tag', element: <Hashtag /> },
			{ path: '/bookmarks', element: <Bookmarks /> },
			{ path: '/messages', element: <Messages /> },
			{ path: '/messages/:userName', element: <Conversation /> },
			{
				path: '/admin',
				element: <Admin />,
				children: [
					{ index: true, element: <AdminMenu /> },
					{ path: 'users', element: <AdminUsersPage /> },
					{ path: 'banned', element: <AdminBanned /> },
					{ path: 'reports', element: <AdminReportsPage /> },
					{ path: 'violations', element: <AdminViolationsPage /> },
					{ path: 'posts', element: <AdminPostsPage /> },
					{ path: 'messages', element: <AdminMessageReportsPage /> },
					{ path: 'metrics', element: <AdminMetricsPage /> },
					{ path: 'replicas', element: <AdminReplicasPage /> },
				],
			},
			{ path: '/notifications', element: <Notifications /> },
			{ path: '/search', element: <Search /> },
		],
	},
	{
		path: '/auth',
		element: <AuthLayout />,
		children: [
			{
				index: true,
				element: (
					<Navigate
						to='login'
						replace
					/>
				),
			},
			{ path: 'register', element: <Register /> },
			{ path: 'login', element: <Login /> },
			{ path: 'verify', element: <Verify /> },
			{ path: 'forgot', element: <Forgot /> },
			{ path: 'reset', element: <Reset /> },
			{ path: 'email', element: <ConfirmEmail /> },
		],
	},
	{ path: '/bench', element: <Bench /> },
	{
		path: '*',
		element: <NotFound />,
	},
]);
