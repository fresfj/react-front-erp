import { Helmet } from 'react-helmet-async';

import { CONFIG } from 'src/config-global';

import { OverviewMenuAnalyticsView } from 'src/sections/overview/erp/view/overview-menu-analytics-view';

// ----------------------------------------------------------------------

const metadata = { title: `Cardápio Digital - ${CONFIG.site.name}` };

export default function OverviewMenuAnalyticsPage() {
  return (
    <>
      <Helmet>
        <title>{metadata.title}</title>
      </Helmet>

      <OverviewMenuAnalyticsView />
    </>
  );
}
