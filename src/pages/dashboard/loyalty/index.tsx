import { Helmet } from 'react-helmet-async';

import { CONFIG } from 'src/config-global';
import { useTranslate } from 'src/locales';

import { LoyaltyListView } from 'src/sections/loyalty/view/loyalty-list-view';

// ----------------------------------------------------------------------

export default function LoyaltyListPage() {
  const { t } = useTranslate('common');

  return (
    <>
      <Helmet>
        <title>{`${t('loyalty.heading')} | Dashboard - ${CONFIG.site.name}`}</title>
      </Helmet>

      <LoyaltyListView />
    </>
  );
}
