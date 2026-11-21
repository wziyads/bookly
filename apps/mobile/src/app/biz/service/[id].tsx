import { BizGate } from '@/features/biz/BizGate';
import { ServiceEditor } from '@/features/biz/editors/ServiceEditor';

export default function Route() {
  return <BizGate><ServiceEditor /></BizGate>;
}
