import { lazy, Suspense } from 'react';
import { Outlet } from 'react-router-dom';

import { SplashScreen } from 'src/components/loading-screen';

import { PublicCartProvider } from 'src/sections/public-store/public-cart-context';
import { PublicStorefrontProvider } from 'src/sections/public-store/public-storefront-context';

// ----------------------------------------------------------------------

const StorefrontPage = lazy(() => import('src/pages/public-store/storefront'));
const ProductDetailPage = lazy(() => import('src/pages/public-store/product-detail'));
const CheckoutPage = lazy(() => import('src/pages/public-store/checkout'));
const AccountPage = lazy(() => import('src/pages/public-store/account'));
const OrdersPage = lazy(() => import('src/pages/public-store/orders'));
const OrderStatusPage = lazy(() => import('src/pages/public-store/order-status'));

export const publicStoreRoutes = [
  {
    path: 'p',
    element: (
      <PublicStorefrontProvider>
        <PublicCartProvider>
          <Suspense fallback={<SplashScreen />}>
            <Outlet />
          </Suspense>
        </PublicCartProvider>
      </PublicStorefrontProvider>
    ),
    children: [
      { path: ':slug', element: <StorefrontPage /> },
      { path: ':slug/produto/:productSlug', element: <ProductDetailPage /> },
      { path: ':slug/mesa/:tableCode', element: <StorefrontPage /> },
      { path: ':slug/mesa/:tableCode/produto/:productSlug', element: <ProductDetailPage /> },
      { path: ':slug/checkout', element: <CheckoutPage /> },
      { path: ':slug/mesa/:tableCode/checkout', element: <CheckoutPage /> },
      { path: ':slug/conta', element: <AccountPage /> },
      { path: ':slug/orders', element: <OrdersPage /> },
      { path: ':slug/order/:orderId', element: <OrderStatusPage /> },
    ],
  },
];
