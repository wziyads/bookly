import { BizGate } from '@/features/biz/BizGate';
import { ClientDetail } from '@/features/biz/clients/ClientDetail';

export default function Route() {
  return <BizGate><ClientDetail /></BizGate>;
}
