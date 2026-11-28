// This toolkit is a community project. Bonterra does not make, endorse or support it.
// People see this once when the toolkit first opens, at the bottom of every page, and in About.

import { useEffect } from "react";
import { useConfirm, type ConfirmOptions } from "./Dialog";

export const ISSUES_URL = "https://github.com/kunalghate/apricot-admin-toolkit/issues";

/** Change this when the notice text changes, so everyone sees the new version once. */
const NOTICE_KEY = "aat.communityNotice.v1";

export const COMMUNITY_LINE = "Community tool. Not affiliated with or supported by Bonterra.";

export const noticeOptions: ConfirmOptions = {
  title: "A community tool, not a Bonterra product",
  tone: "info",
  hideCancel: true,
  confirmLabel: "I understand",
  body: (
    <div className="space-y-3">
      <p>
        Apricot Admin Toolkit is an independent community project. It is <strong>not made, endorsed or supported by Bonterra</strong>.
      </p>
      <p>
        Please don't contact Bonterra support about this toolkit. For questions or problems,{" "}
        <a href={ISSUES_URL} target="_blank" rel="noreferrer" className="text-brand-700 underline underline-offset-2">
          open an issue on GitHub
        </a>
        .
      </p>
      <p>
        It uses the Apricot API with your organization's own credentials, so your organization's agreement with Bonterra applies.
        Try new tasks in your Sandbox before Production.
      </p>
      <p className="text-stone-500">
        The toolkit is provided as is, without warranty. Bonterra and Apricot names and logos are used only to identify the product it
        works with.
      </p>
    </div>
  ),
};

const seen = () => {
  try {
    return localStorage.getItem(NOTICE_KEY) === "1";
  } catch {
    return false;
  }
};
const markSeen = () => {
  try {
    localStorage.setItem(NOTICE_KEY, "1");
  } catch {}
};

/** Shows the notice the first time the toolkit opens in this browser. */
export function useCommunityNotice() {
  const confirm = useConfirm();
  useEffect(() => {
    if (seen()) return;
    confirm(noticeOptions).then(markSeen);
  }, []);
}

/** The line at the bottom of the page, with About to read the notice again. */
export function CommunityFooter({ className = "" }: { className?: string }) {
  const confirm = useConfirm();
  return (
    <div className={`text-[11px] leading-snug text-stone-400 ${className}`}>
      {COMMUNITY_LINE}{" "}
      <button onClick={() => confirm(noticeOptions)} className="underline underline-offset-2 hover:text-stone-600 cursor-pointer">
        About
      </button>
    </div>
  );
}
