import { useTranslation } from 'react-i18next';
import { Button } from '../../elements/Button';
import { Popup } from '../Popup';

export interface BlockPopupProps {
	userName: string;
	/** The viewer has blocked this account already, so confirming lifts the block. */
	isBlocked: boolean;
	isOpen: boolean;
	onClose: () => void;
	onConfirm: () => void;
}

/** Asks before blocking (a lasting, two-way thing); lifting a block asks too, to keep it simple. */
export function BlockPopup({ userName, isBlocked, isOpen, onClose, onConfirm }: BlockPopupProps) {
	const { t } = useTranslation();

	return (
		<Popup
			isOpen={isOpen}
			onClose={onClose}
			title={t(isBlocked ? 'profile.unblockTitle' : 'profile.blockTitle', { name: userName })}
			footer={
				<>
					<Button
						type='button'
						onClick={onClose}
					>
						{t('common.cancel')}
					</Button>
					<Button
						type='button'
						onClick={onConfirm}
					>
						{t(isBlocked ? 'profile.unblockConfirm' : 'profile.blockConfirm')}
					</Button>
				</>
			}
		>
			<p className='text-sm'>{t(isBlocked ? 'profile.unblockHint' : 'profile.blockHint')}</p>
		</Popup>
	);
}
