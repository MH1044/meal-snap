/** Support signpost to Beat, the UK's eating disorder charity. Details checked 2026-12-14. */
export function BeatSupport({ hideNumbersHint = false }: { hideNumbersHint?: boolean }) {
  return (
    <div class="beat" data-testid="beat-support">
      <p>
        <strong>If food, eating or your body feel hard to think about, you do not have to deal with it alone.</strong> Beat, the UK’s eating disorder charity, offers free, confidential support.
      </p>
      <ul>
        <li>
          Helpline (3pm to 8pm, Monday to Friday): England <a href="tel:08088010677">0808 801 0677</a>, Scotland <a href="tel:08088010432">0808 801 0432</a>, Wales{' '}
          <a href="tel:08088010433">0808 801 0433</a>, Northern Ireland <a href="tel:08088010434">0808 801 0434</a>
        </li>
        <li>
          Web chat and email: <a href="https://www.beateatingdisorders.org.uk/get-information-and-support/get-help-for-myself/">beateatingdisorders.org.uk</a>
        </li>
        <li>
          If you are in immediate danger, call 999. You can talk to Samaritans any time on <a href="tel:116123">116 123</a>.
        </li>
      </ul>
      {hideNumbersHint ? (
        <p class="hint">You can turn on “Hide numbers” above to log foods without seeing any numbers.</p>
      ) : (
        <p class="hint">
          You can turn on “Hide numbers” in <a href="#/settings">Settings</a> to log foods without seeing any numbers.
        </p>
      )}
    </div>
  );
}
