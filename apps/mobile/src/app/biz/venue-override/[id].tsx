import { BizGate } from '@/features/biz/BizGate';
import { VenueOverrideEditor } from '@/features/biz/venue/VenueOverrideEditor';

export default function Route() {
  return <BizGate><VenueOverrideEditor /></BizGate>;
}
