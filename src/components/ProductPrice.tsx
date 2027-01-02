import { useFormattedPrice } from '@/hooks/useFormattedPrice';
export default function ProductPrice({ amount, currency = 'GHS', original, className = '' }: { amount: string; currency?: string; original?: string; className?: string }) {
  const { formatPrice } = useFormattedPrice();
  const discounted = Number.isFinite(Number(original)) && Number(original) > Number(amount);
  return <span className={`relative inline-flex items-baseline gap-2 ${className}`}>
    {discounted && <del className="font-normal text-muted-foreground decoration-1"><span className="sr-only">Original price </span>{formatPrice(original!, currency)}</del>}
    <span><span className="sr-only">{discounted ? 'Sale price ' : 'Price '}</span>{formatPrice(amount, currency)}</span>
  </span>;
}
