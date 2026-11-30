import type { SVGProps } from 'react';

/** Fingerprint whorl drawn like the heroicons outline set, so it sits next to them in action rows. */
export function WhorlIcon(props: SVGProps<SVGSVGElement>) {
	return (
		<svg
			xmlns='http://www.w3.org/2000/svg'
			viewBox='0 0 24 24'
			fill='none'
			stroke='currentColor'
			strokeLinecap='round'
			strokeLinejoin='round'
			aria-hidden='true'
			{...props}
		>
			<path d='M3 12a9 9 0 0118 0v4M6 13v-1a6 6 0 0112 0v6M9 14v-2a3 3 0 016 0v7M12 13v6' />
		</svg>
	);
}
