import { postCreated } from './events';
import { prependPost } from './useInfiniteList';

// A post the user just made goes to the top of the lists that would show it, whether or not they
// are on screen: they are kept in memory, so it is already there when the user gets to them. A
// list that was never loaded (or expired) loads fresh anyway, and the post is in it.
postCreated.on((post) => {
	// Feed lists are named after the account (see `Scroll.tsx`); the author is the signed-in user.
	prependPost(`feed:forYou:${post.authorID}`, post);
	prependPost(`feed:latest:${post.authorID}`, post);
	prependPost(`profile:${post.authorID}:${post.parentPostID ? 'replies' : 'posts'}`, post);
});
