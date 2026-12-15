import { BeatSupport } from '../components/BeatSupport';
import { OffAttribution } from '../components/OffAttribution';
import site from '../../config/site.json';
import { IS_APP } from '../../lib/native';

export function About() {
  return (
    <section class="view about">
      <h1>About Ladlelog</h1>
      <section class="card">
        <h2>What it is</h2>
        <p>
          Ladlelog is a food diary that estimates. You can log a meal from a photo, a barcode, a search, a saved food or by typing it in. Photo estimates come from an AI model you choose, and you check every item before it is saved. <strong>Estimates can be wrong.</strong>
        </p>
        {IS_APP ? (
          <p>Your diary stays on this device. You sign in with publik, which counts that the app was opened and runs the photo estimates you ask for. You can turn the counting off in Settings.</p>
        ) : (
          <p>Your diary stays on this device. There is no account, no analytics and no tracking.</p>
        )}
      </section>
      <section class="card">
        <h2>What it is not</h2>
        <p>Ladlelog is not a weight-loss programme, a medical device or a source of medical, nutrition or diabetes advice. It does not calculate insulin or medicine doses. It is for adults (18+). Talk to a qualified professional about your health.</p>
      </section>
      <section class="card">
        <h2>Support</h2>
        <BeatSupport />
      </section>
      <section class="card">
        <h2>Data and credits</h2>
        <OffAttribution />
        <p>
          Ladlelog is free software under the <a href="https://www.gnu.org/licenses/agpl-3.0.html">GNU Affero General Public Licence v3.0</a>. Read or change the <a href={site.repoUrl}>source code</a>. Built with AI assistance.
        </p>
        <p>
          <a href="/privacy/">Privacy</a> · <a href="/terms/">Terms</a>{!IS_APP && <> · <a href="/support/">Pricing and support</a></>}
        </p>
      </section>
    </section>
  );
}
