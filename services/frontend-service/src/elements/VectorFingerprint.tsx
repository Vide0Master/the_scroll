import { foldVector } from '../scripts/fingerprint';

export interface VectorFingerprintProps {
	vector: number[];
	label: string;
}

const COLUMNS = 32;
const ROWS = 3;
const CELL = 10;
const INSET = 2;

/**
 * A vector as a short wide lattice of diagonals, one per folded number: "/" in the accent colour
 * for a positive value, "\" in the text colour for a negative one, thicker the bigger the value.
 * The same vector always gives the same picture.
 */
export function VectorFingerprint({ vector, label }: VectorFingerprintProps) {
	const cells = foldVector(vector, COLUMNS * ROWS);
	const peak = Math.max(...cells.map(Math.abs)) || 1;

	return (
		<svg
			viewBox={`0 0 ${COLUMNS * CELL} ${ROWS * CELL}`}
			role='img'
			aria-label={label}
			className='block w-full border border-line'
		>
			{cells.map((value, i) => {
				const x = (i % COLUMNS) * CELL;
				const y = Math.floor(i / COLUMNS) * CELL;
				const near = INSET;
				const far = CELL - INSET;
				const isPositive = value >= 0;

				return (
					<line
						key={i}
						x1={x + near}
						y1={isPositive ? y + far : y + near}
						x2={x + far}
						y2={isPositive ? y + near : y + far}
						className={isPositive ? 'stroke-accent' : 'stroke-main'}
						strokeOpacity={isPositive ? 1 : 0.75}
						strokeWidth={0.6 + (Math.abs(value) / peak) ** 0.7 * 2.4}
					/>
				);
			})}
		</svg>
	);
}
