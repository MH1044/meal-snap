import { useFormat } from '../state';
import type { Nutrients } from '../../lib/types';

export function NutrientLine({ n }: { n: Nutrients }) {
  const fmt = useFormat();
  if (fmt.hidden) return null;
  const parts = (
    [
      ['Protein', n.protein, 'protein'],
      ['Carbs', n.carbs, 'carbs'],
      ['Fat', n.fat, 'fat'],
    ] as const
  ).filter(([, r]) => r);
  if (!parts.length) return null;
  return (
    <p class="nutrients">
      {parts.map(([label, r, k]) => (
        <span key={k}>
          {label} {fmt.nutrient(r, k)}
        </span>
      ))}
    </p>
  );
}
