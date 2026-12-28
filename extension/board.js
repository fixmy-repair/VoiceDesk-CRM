(() => {
  if (location.pathname.replace(/\/$/, "") !== "/checkins/board") return;
  chrome.runtime
    .sendMessage({ type: "board-ready" })
    .then((number) => {
      if (!/^\d{1,20}$/.test(number ?? "")) return;
      const canonical = (s) => s.replace(/^0+(?=\d)/, "");
      let last = null;
      const until = Date.now() + 35000;
      const poll = setInterval(() => {
        if (
          Date.now() > until ||
          location.pathname.replace(/\/$/, "") !== "/checkins/board"
        ) {
          clearInterval(poll);
          if (location.pathname.includes("/checkins/board"))
            document.title = "Find #" + number + " · MyRepairApp";
          return;
        }
        const matches = [
          ...document.querySelectorAll('button,[role="button"]'),
        ].filter((el) => {
          if (
            el.disabled ||
            el.getAttribute("aria-disabled") === "true" ||
            !el.getClientRects().length
          )
            return false;
          const label = (
            el.getAttribute("aria-label") ||
            el.innerText ||
            ""
          ).trim();
          const id = label.match(/^Ticket\s*#\s*(\d{1,20})(?![\w-])/i)?.[1];
          return id && canonical(id) === canonical(number);
        });
        if (matches.length !== 1) {
          last = null;
          return;
        }
        if (last !== matches[0]) {
          last = matches[0];
          return;
        }
        clearInterval(poll);
        last.click();
      }, 300);
    })
    .catch(() => {});
})();
