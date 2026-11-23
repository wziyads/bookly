import { BizGate } from '@/features/biz/BizGate';
import { BizReviews } from '@/features/reviews/BizReviews';

export default function Route() {
  return <BizGate><BizReviews /></BizGate>;
}
