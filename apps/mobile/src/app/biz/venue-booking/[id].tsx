import { BizGate } from '@/features/biz/BizGate';
import { BizVenueBookingDetail } from '@/features/biz/venue/BizVenueBookingDetail';

export default function Route() {
  return <BizGate><BizVenueBookingDetail /></BizGate>;
}
