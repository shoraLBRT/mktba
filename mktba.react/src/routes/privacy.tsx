import type { RouteHandle } from '../app/routeHandle';
import { PageMeta } from '../components/PageMeta';
import { useLocale } from '../localization/hooks';
import PrivacyPage from '../pages/PrivacyPage';
import { PRIVACY_PATH } from '../shared/privacy';

export const handle: RouteHandle = { ownsMeta: true };

/**
 * The privacy policy (N-12, #154): a static page, in the server HTML and open to search engines
 * (its own canonical). Linked from the footer and the consent banner.
 */
export default function PrivacyRoute() {
  const t = useLocale().privacyPage;

  return (
    <>
      <PageMeta title={t.title} description={t.description} path={PRIVACY_PATH} image={null} />
      <PrivacyPage />
    </>
  );
}
