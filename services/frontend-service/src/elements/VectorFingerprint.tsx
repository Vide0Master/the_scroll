export interface VectorFingerprintProps {
	vector: number[];
	label: string;
	columns?: number;
}

const CELL = 10;

/**
 * A vector as a grid of cells, one per number: accent for positive, text colour for negative,
 * the stronger the value the stronger the colour. The same vector always gives the same picture.
 */
export function VectorFingerprint({ vector, label, columns = 16 }: VectorFingerprintProps) {
	const rows = Math.ceil(vector.length / columns);
	const peak = Math.max(...vector.map(Math.abs)) || 1;

	return (
		<svg
			viewBox={`0 0 ${columns * CELL} ${rows * CELL}`}
			role='img'
			aria-label={label}
			className='block w-full max-w-xs border border-line'
		>
			{vector.map((value, i) => (
				<rect
					key={i}
					x={(i % columns) * CELL + 0.5}
					y={Math.floor(i / columns) * CELL + 0.5}
					width={CELL - 1}
					height={CELL - 1}
					className={value >= 0 ? 'fill-accent' : 'fill-main'}
					fillOpacity={0.08 + 0.92 * (Math.abs(value) / peak) ** 0.7}
				/>
			))}
		</svg>
	);
}
