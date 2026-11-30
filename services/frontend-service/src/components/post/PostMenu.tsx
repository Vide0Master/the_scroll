import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { EllipsisHorizontalIcon } from '@heroicons/react/24/outline';

export interface PostMenuItem {
	name: string;
	label: string;
	onSelect: () => void;
}

const itemClass =
	'block w-full text-left px-3 py-1.5 font-mono text-xs lowercase text-main hover:bg-hover';

/** The "more" button of a post and the rarely used actions behind it (report, edit, delete, remove). */
export function PostMenu({ items }: { items: PostMenuItem[] }) {
	const { t } = useTranslation();
	const [isOpen, setIsOpen] = useState(false);
	const rootRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		if (!isOpen) {
			return;
		}

		const close = (event: PointerEvent | KeyboardEvent) => {
			if (
				event instanceof KeyboardEvent
					? event.key === 'Escape'
					: !rootRef.current?.contains(event.target as Node)
			) {
				setIsOpen(false);
			}
		};

		document.addEventListener('pointerdown', close);
		document.addEventListener('keydown', close);

		return () => {
			document.removeEventListener('pointerdown', close);
			document.removeEventListener('keydown', close);
		};
	}, [isOpen]);

	if (items.length === 0) {
		return null;
	}

	return (
		<div
			ref={rootRef}
			className='relative pointer-events-auto'
		>
			<button
				type='button'
				aria-label={t('post.more')}
				aria-haspopup='menu'
				aria-expanded={isOpen}
				onClick={() => setIsOpen((open) => !open)}
				className='flex items-center p-1.5 hover:text-main hover:bg-hover'
			>
				<EllipsisHorizontalIcon
					className='size-[18px]'
					strokeWidth={1.25}
				/>
			</button>
			{isOpen && (
				<div
					role='menu'
					className='absolute right-0 top-full z-10 mt-1 min-w-32 border border-line bg-surface'
				>
					{items.map((item) => (
						<button
							key={item.name}
							type='button'
							role='menuitem'
							data-action={item.name}
							onClick={() => {
								setIsOpen(false);
								item.onSelect();
							}}
							className={itemClass}
						>
							{item.label}
						</button>
					))}
				</div>
			)}
		</div>
	);
}
