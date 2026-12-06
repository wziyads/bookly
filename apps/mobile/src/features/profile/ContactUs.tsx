import { t } from '@/i18n';
import { CONTACT } from '@/lib/contact';
import { useOpenLink } from '@/lib/useOpenLink';
import { Button, ErrorText } from '@/theme/ui';

/** «تواصل معنا»: one button for each of the email and the WhatsApp number that is set; nothing when neither is. */
export function ContactUs() {
  const { open, failed } = useOpenLink();
  const whatsapp = CONTACT.whatsapp.replace(/\D/g, '');
  return (
    <>
      {CONTACT.email ? <Button label={t('profile.contactEmail')} variant="secondary" onPress={() => open(`mailto:${CONTACT.email}`)} /> : null}
      {whatsapp ? <Button label={t('profile.contactWhatsapp')} variant="secondary" onPress={() => open(`https://wa.me/${whatsapp}`)} /> : null}
      {failed ? <ErrorText text={t('business.linkFailed')} /> : null}
    </>
  );
}
