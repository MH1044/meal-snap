import { useEffect, useState } from 'preact/hooks';
import { get } from '../../lib/db';

export function PhotoThumb({ id }: { id: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let u: string | null = null;
    let live = true;
    get('photos', id).then((p) => {
      if (!live || !p) return;
      u = URL.createObjectURL(p.blob);
      setUrl(u);
    });
    return () => {
      live = false;
      if (u) URL.revokeObjectURL(u);
    };
  }, [id]);
  if (!url) return null;
  return <img class="thumb" src={url} alt="" width={48} height={48} />;
}
