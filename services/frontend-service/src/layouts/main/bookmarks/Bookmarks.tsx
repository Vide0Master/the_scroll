import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '../../../components/layout/PageHeader';
import { PostList } from '../../../components/PostList';
import { api } from '../../../scripts/api';
import { useCurrentUser } from '../../../providers/AuthContext';
import { usePostList } from '../../../scripts/useInfiniteList';

/** The signed-in person's saved posts; private, nobody else can list or count them. */
export default function Bookmarks() {
	const { t } = useTranslation();
	const navigate = useNavigate();
	const { user } = useCurrentUser();
	const list = usePostList(`bookmarks:${user?.userID ?? ''}`, (cursor) =>
		api.posts.bookmarks(cursor),
	);

	return (
		<>
			<PageHeader
				title={t('bookmarks.title')}
				onBack={() => navigate(-1)}
			/>
			<PostList
				list={list}
				emptyText={t('bookmarks.empty')}
				errorText={t('bookmarks.loadError')}
			/>
		</>
	);
}
