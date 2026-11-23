import { BizGate } from '@/features/biz/BizGate';
import { RoomEditor } from '@/features/biz/editors/RoomEditor';

export default function Route() {
  return <BizGate><RoomEditor /></BizGate>;
}
