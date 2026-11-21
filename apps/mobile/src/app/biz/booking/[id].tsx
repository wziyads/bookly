import { BizGate } from '@/features/biz/BizGate';
import { BizBookingDetail } from '@/features/biz/calendar/BizBookingDetail';

export default function BizBookingRoute() {
  return <BizGate><BizBookingDetail /></BizGate>;
}
