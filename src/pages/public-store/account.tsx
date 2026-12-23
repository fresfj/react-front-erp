import { Helmet } from 'react-helmet-async';

import { CONFIG } from 'src/config-global';

import { PublicAccountView } from 'src/sections/public-store/view/public-account-view';

// ----------------------------------------------------------------------

export default function PublicAccountPage() {
  return (
    <>
      <Helmet>
        <title>{`Minha Conta | ${CONFIG.site.name}`}</title>
      </Helmet>

      <PublicAccountView />
    </>
  );
}
