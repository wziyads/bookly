import { BizGate } from '@/features/biz/BizGate';
import { VenueSessionEditor } from '@/features/biz/venue/VenueSessionEditor';

export default function Route() {
  return <BizGate><VenueSessionEditor /></BizGate>;
}
