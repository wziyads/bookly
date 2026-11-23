import { BizGate } from '@/features/biz/BizGate';
import { Photos } from '@/features/biz/photos/Photos';

export default function Route() {
  return <BizGate><Photos /></BizGate>;
}
