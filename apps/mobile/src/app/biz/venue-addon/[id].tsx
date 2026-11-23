import { BizGate } from '@/features/biz/BizGate';
import { VenueAddonEditor } from '@/features/biz/venue/VenueAddonEditor';

export default function Route() {
  return <BizGate><VenueAddonEditor /></BizGate>;
}
