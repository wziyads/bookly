import { BizGate } from '@/features/biz/BizGate';
import { StaffEditor } from '@/features/biz/editors/StaffEditor';

export default function Route() {
  return <BizGate><StaffEditor /></BizGate>;
}
