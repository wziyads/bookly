import { BizGate } from '@/features/biz/BizGate';
import { HoursEditor } from '@/features/biz/hours/HoursEditor';

export default function Route() {
  return <BizGate><HoursEditor /></BizGate>;
}
