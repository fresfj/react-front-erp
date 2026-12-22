import { Helmet } from 'react-helmet-async';

import { CONFIG } from 'src/config-global';

import { PublicProductDetailView } from 'src/sections/public-store/view/public-product-detail-view';

// ----------------------------------------------------------------------

export default function PublicProductDetailPage() {
  return (
    <>
      <Helmet>
        <title>{`Produto | ${CONFIG.site.name}`}</title>
      </Helmet>

      <PublicProductDetailView />
    </>
  );
}
