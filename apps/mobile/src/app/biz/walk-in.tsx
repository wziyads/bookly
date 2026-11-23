import { BizGate } from '@/features/biz/BizGate';
import { WalkIn } from '@/features/biz/calendar/WalkIn';

export default function WalkInRoute() {
  return <BizGate><WalkIn /></BizGate>;
}
