import { BizGate } from '@/features/biz/BizGate';
import { VenueTermsEditor } from '@/features/biz/venue/VenueTermsEditor';

export default function Route() {
  return <BizGate><VenueTermsEditor /></BizGate>;
}
