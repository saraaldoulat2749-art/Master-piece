(() => {
  if (window.NabdaAssistantWidget) return;

  const languageOf = value => String(value || document.documentElement.lang || "en").toLowerCase().startsWith("ar") ? "ar" : "en";
  const make = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };
  function iconSvg(kind) {
    const paths = {
      calendar: ["M8 2v4M16 2v4M3 10h18", "M5 4h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z"],
      heart: ["M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"],
      pharmacy: ["M12 3v18M3 12h18", "M4 4h16v16H4z"],
      store: ["M3 9l2-5h14l2 5v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9Z", "M3 9h18M9 21v-8h6v8"],
      clipboard: ["M9 3h6l1 3H8l1-3Z", "M7 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2", "M8 11h8M8 15h8"],
      clock: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z", "M12 6v6l4 2"],
      wallet: ["M3 6h16a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6Z", "M3 6V5a2 2 0 0 1 2-2h13", "M16 13h5v4h-5a2 2 0 0 1 0-4Z"],
      bell: ["M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 21h4"],
      chart: ["M4 20V4M4 20h17", "M8 16l4-5 3 2 5-7"],
      grid: ["M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z"],
      check: ["M4 12l5 5L20 6", "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z"],
      mail: ["M3 5h18v14H3z", "M3 7l9 7 9-7"],
      camera: ["M4 7h3l2-3h6l2 3h3a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z", "M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z"],
      mic: ["M12 15a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v7a3 3 0 0 0 3 3Z", "M5 11a7 7 0 0 0 14 0M12 18v4M8 22h8"],
      send: ["M12 19V5M5 12l7-7 7 7"]
    };
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.8");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    for (const shape of paths[kind] || paths.grid) {
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", shape);
      svg.append(path);
    }
    return svg;
  }

  function makeRobotFigure() {
    const figure = make("div", "nabda-mascot-robot");
    figure.setAttribute("aria-hidden", "true");
    const antenna = make("span", "nabda-mascot-antenna");
    antenna.append(make("i"));
    const head = make("span", "nabda-mascot-head");
    head.append(make("span", "nabda-mascot-side-panel nabda-mascot-side-panel--left"), make("span", "nabda-mascot-side-panel nabda-mascot-side-panel--right"));
    const face = make("span", "nabda-mascot-face");
    for (const side of ["left", "right"]) {
      const eye = make("span", `nabda-mascot-eye nabda-mascot-eye--${side}`);
      const pupil = make("span", "nabda-mascot-pupil");
      pupil.append(make("i", "nabda-mascot-glint"), make("i", "nabda-mascot-dot"));
      eye.append(make("span", "nabda-mascot-eye-ring"), pupil);
      face.append(eye);
    }
    face.append(make("span", "nabda-mascot-mouth"));
    head.append(face);
    const body = make("span", "nabda-mascot-body");
    body.append(
      make("span", "nabda-mascot-scrub"),
      make("span", "nabda-mascot-lapel nabda-mascot-lapel--left"),
      make("span", "nabda-mascot-lapel nabda-mascot-lapel--right"),
      make("span", "nabda-mascot-seam"),
      make("span", "nabda-mascot-badge")
    );
    const badgeLogo = make("img");
    badgeLogo.src = "/images/nabda-transparent-logo-v12.png";
    badgeLogo.alt = "";
    badgeLogo.setAttribute("aria-hidden", "true");
    body.querySelector(".nabda-mascot-badge").append(badgeLogo);
    const makeArm = side => make("span", `nabda-mascot-arm nabda-mascot-arm--${side}`);
    const bubble = make("span", "nabda-mascot-bubble");
    bubble.append(make("i"), make("i"), make("i"));
    const particles = make("span", "nabda-mascot-particles");
    for (let index = 0; index < 4; index += 1) particles.append(make("i", `nabda-mascot-particle nabda-mascot-particle--${index + 1}`));
    figure.append(particles, antenna, head, make("span", "nabda-mascot-neck"), body, makeArm("left"), makeArm("right"), bubble);
    return figure;
  }

  function watchRobotEyes(figure) {
    if (!figure || figure.dataset.gazeReady) return;
    figure.dataset.gazeReady = "true";
    let frame = 0;
    let pointerX = 0;
    let pointerY = 0;
    document.addEventListener("pointermove", event => {
      pointerX = event.clientX;
      pointerY = event.clientY;
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const eyes = figure.querySelector(".nabda-mascot-face")?.getBoundingClientRect();
        if (!eyes?.width || !eyes.height) return;
        const horizontal = Math.max(-1, Math.min(1, (pointerX - (eyes.left + eyes.width / 2)) / Math.max(window.innerWidth / 2, 1)));
        const vertical = Math.max(-1, Math.min(1, (pointerY - (eyes.top + eyes.height / 2)) / Math.max(window.innerHeight / 2, 1)));
        const eye = figure.querySelector(".nabda-mascot-eye");
        const eyeBounds = eye?.getBoundingClientRect();
        if (!eyeBounds?.width || !eyeBounds.height) return;
        // Keep the pupil inside the luminous ring while still making the gaze visible.
        figure.style.setProperty("--gaze-x", `${horizontal * eyeBounds.width * 0.12}px`);
        figure.style.setProperty("--gaze-y", `${vertical * eyeBounds.height * 0.12}px`);
      });
    });
    const resetGaze = () => {
      figure.style.setProperty("--gaze-x", "0px");
      figure.style.setProperty("--gaze-y", "0px");
    };
    window.addEventListener("blur", resetGaze);
    document.addEventListener("pointerout", event => {
      if (!event.relatedTarget) resetGaze();
    });
  }

  const speechRecognitionAvailable = "SpeechRecognition" in window || "webkitSpeechRecognition" in window;
  const speechOutputAvailable = "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const speech = {
    recognition: null,
    start({ language, onText, onEnd, onError }) {
      if (!Recognition) throw new Error("unsupported");
      const recognition = new Recognition();
      recognition.lang = language === "ar" ? "ar-JO" : "en-US";
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;
      recognition.onresult = event => {
        let interim = "";
        let final = "";
        for (let index = event.resultIndex; index < event.results.length; index += 1) {
          const result = event.results[index];
          if (result.isFinal) final += result[0]?.transcript || "";
          else interim += result[0]?.transcript || "";
        }
        onText(interim, final);
      };
      recognition.onerror = event => onError(event.error || "error");
      recognition.onend = onEnd;
      this.recognition = recognition;
      recognition.start();
      return recognition;
    },
    stop() {
      const current = this.recognition;
      this.recognition = null;
      if (current) { current.onend = null; current.onerror = null; try { current.abort(); } catch { /* Already stopped. */ } }
    },
    speak(text, language, onEnd) {
      if (!speechOutputAvailable) return false;
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = language === "ar" ? "ar-JO" : "en-US";
      const voices = window.speechSynthesis.getVoices();
      utterance.voice = voices.find(voice => voice.lang.toLowerCase() === utterance.lang.toLowerCase())
        || voices.find(voice => voice.lang.toLowerCase().startsWith(language)) || null;
      utterance.onend = onEnd;
      utterance.onerror = onEnd;
      window.speechSynthesis.speak(utterance);
      return true;
    },
    cancel() { if (speechOutputAvailable) window.speechSynthesis.cancel(); }
  };
  window.NabdaSpeechAdapter = speech;

  function start() {
    if (!window.i18next?.isInitialized || !window.CarePlusApi) return;
    const host = make("div", "nabda-assistant");
    host.dataset.state = "idle";
    const launcher = make("button", "nabda-assistant__launcher");
    launcher.type = "button";
    launcher.setAttribute("aria-expanded", "false");
    const launcherVisual = make("span", "nabda-assistant__launcher-visual");
    const launcherRobot = makeRobotFigure();
    launcherRobot.classList.add("nabda-mascot-robot--launcher");
    launcherVisual.append(launcherRobot);
    const launcherLabel = make("span", "nabda-assistant__launcher-label");
    launcher.append(launcherVisual, launcherLabel);

    const panel = make("section", "nabda-assistant__panel");
    panel.hidden = true;
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "false");
    const header = make("header", "nabda-assistant__header");
    const mascot = make("span", "nabda-assistant__mascot");
    const headerRobot = makeRobotFigure();
    headerRobot.classList.add("nabda-mascot-robot--compact");
    mascot.append(headerRobot);
    const headingGroup = make("div", "nabda-assistant__heading");
    const title = make("h2");
    title.id = "nabda-assistant-title";
    const subtitle = make("p");
    headingGroup.append(title, subtitle);
    const headerActions = make("div", "nabda-assistant__header-actions");
    const informationButton = make("button", "nabda-assistant__icon-button", "ⓘ");
    informationButton.type = "button";
    informationButton.setAttribute("aria-expanded", "false");
    informationButton.setAttribute("aria-controls", "nabda-assistant-information");
    const languageButton = make("button", "nabda-assistant__icon-button");
    languageButton.type = "button";
    const muteButton = make("button", "nabda-assistant__icon-button");
    muteButton.type = "button";
    const stopButton = make("button", "nabda-assistant__icon-button");
    stopButton.type = "button";
    const closeButton = make("button", "nabda-assistant__icon-button");
    closeButton.type = "button";
    headerActions.append(informationButton, languageButton, muteButton, stopButton, closeButton);
    header.append(mascot, headingGroup, headerActions);
    panel.setAttribute("aria-labelledby", title.id);

    const status = make("p", "nabda-assistant__status");
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    const quota = make("div", "nabda-assistant__quota");
    const quotaText = make("span");
    const upgrade = make("a", "nabda-assistant__upgrade");
    upgrade.href = "/Patient/Payment/Index";
    upgrade.hidden = true;
    const urgentHelp = make("a", "nabda-assistant__emergency");
    urgentHelp.href = "tel:911";
    urgentHelp.hidden = true;
    quota.append(quotaText, upgrade, urgentHelp);

    const transcript = make("div", "nabda-assistant__transcript");
    transcript.setAttribute("aria-label", "Conversation");
    transcript.setAttribute("aria-live", "polite");
    const notices = make("div", "nabda-assistant__notices");
    const privacy = make("p", "nabda-assistant__privacy");
    const emergencyLink = make("a", "nabda-assistant__emergency");
    emergencyLink.href = "tel:911";
    const information = make("div", "nabda-assistant__information");
    information.id = "nabda-assistant-information";
    information.hidden = true;
    information.append(privacy, emergencyLink);
    const historyTools = make("div", "nabda-assistant__history-tools");
    const newChat = make("button", "nabda-assistant__action-button");
    const historyButton = make("button", "nabda-assistant__action-button");
    const saveChat = make("button", "nabda-assistant__action-button");
    for (const button of [newChat, historyButton, saveChat]) button.type = "button";
    historyTools.append(newChat, historyButton, saveChat);
    const historyList = make("div", "nabda-assistant__history-list");
    historyList.hidden = true;

    const form = make("form", "nabda-assistant__composer");
    const input = make("textarea", "nabda-assistant__input");
    input.rows = 1;
    input.maxLength = 800;
    input.required = false;
    input.autocomplete = "off";
    const imageInput = make("input", "nabda-assistant__image-input");
    imageInput.type = "file";
    imageInput.accept = "image/jpeg,image/png,image/webp";
    imageInput.hidden = true;
    const attachmentPreview = make("div", "nabda-assistant__attachment-preview");
    attachmentPreview.hidden = true;
    const attachmentImage = make("img", "nabda-assistant__attachment-image");
    const attachmentLabel = make("span", "nabda-assistant__attachment-label");
    const imageKindSelect = make("select", "nabda-assistant__attachment-kind");
    for (const kind of ["medicine", "store"]) {
      const option = make("option");
      option.value = kind;
      imageKindSelect.append(option);
    }
    imageKindSelect.value = "medicine";
    const removeAttachment = make("button", "nabda-assistant__icon-button nabda-assistant__attachment-remove", "×");
    removeAttachment.type = "button";
    attachmentPreview.append(attachmentImage, attachmentLabel, imageKindSelect, removeAttachment);
    const composerControls = make("div", "nabda-assistant__composer-controls");
    const attachButton = make("button", "nabda-assistant__icon-button nabda-assistant__attach");
    attachButton.type = "button";
    const microphone = make("button", "nabda-assistant__icon-button nabda-assistant__mic");
    microphone.type = "button";
    const send = make("button", "nabda-assistant__send");
    send.type = "submit";
    composerControls.append(attachButton, microphone, send);
    form.append(imageInput, input, composerControls);
    const composerNote = make("p", "nabda-assistant__composer-note");
    panel.append(header, information, status, quota, historyTools, historyList, transcript, notices, attachmentPreview, form, composerNote);
    host.append(launcher, panel);
    document.body.append(host);
    watchRobotEyes(launcherRobot);
    watchRobotEyes(headerRobot);

    let usage = null;
    let usageExpiryTimer;
    let signedIn = true;
    let allowedRole = true;
    let usageChecked = false;
    let opened = false;
    let busy = false;
    let voiceReplies = false;
    let listening = false;
    let cancelListening = false;
    let finalVoiceText = "";
    let selectedImageFile = null;
    let selectedImageUrl = null;
    let uiLanguage = languageOf(document.documentElement.lang);
    let chatLanguage = uiLanguage;
    let chatLanguageManuallySet = false;
    let conversationKey = randomRequestId();
    let savedConversationId = null;
    const transcriptImageUrls = new Set();
    const uiT = (key, options = {}) => window.i18next.getFixedT(uiLanguage, "ai")(`widget.${key}`, options);
    const chatT = (key, options = {}) => window.i18next.getFixedT(chatLanguage, "ai")(`widget.${key}`, options);
    const currentLanguage = () => chatLanguage;
    // Commands go through the same authenticated chat endpoint as typed messages.
    const quickActions = {
      user: [["appointments", "my appointments"], ["homeCare", "home care"], ["quickPharmacy", "nearby pharmacies"], ["store", "show store products"], ["orders", "my orders"]],
      doctor: [["appointments", "my appointments"], ["quickHours", "show my working hours"], ["quickEarnings", "show my earnings"], ["quickNotifications", "show my notifications"]],
      nurse: [["quickRequests", "show my care requests"], ["quickHours", "show my working hours"], ["quickServices", "show my services"], ["quickEarnings", "show my earnings"], ["quickNotifications", "show my notifications"]],
      pharmacy: [["quickInventory", "show my inventory"], ["quickPharmacyOrders", "show new orders"], ["quickSales", "show my sales"], ["quickEarnings", "show my earnings"], ["quickNotifications", "show my notifications"]],
      admin: [["quickStats", "show platform statistics"], ["quickApplications", "show pending applications"], ["quickInventory", "show product inventory"], ["quickFinance", "show financial reports"], ["quickContacts", "show contact messages"], ["quickNotifications", "show my notifications"]]
    };
    const dateFormat = value => new Intl.DateTimeFormat(uiLanguage === "ar" ? "ar-JO-u-nu-latn" : "en-JO", {
      timeZone: "Asia/Amman", dateStyle: "medium", timeStyle: "short"
    }).format(new Date(value));

    function state(value, messageKey) {
      host.dataset.state = value;
      status.textContent = uiT(messageKey || value);
    }
    function updateLabels() {
      title.textContent = uiT("title");
      subtitle.textContent = uiT("subtitle");
      launcher.setAttribute("aria-label", uiT("open"));
      launcher.title = uiT("open");
      launcherLabel.textContent = uiT("launchLabel");
      closeButton.textContent = "×";
      closeButton.setAttribute("aria-label", uiT("close"));
      languageButton.textContent = currentLanguage() === "ar" ? "العربية" : "English";
      languageButton.setAttribute("aria-label", uiT(currentLanguage() === "ar" ? "switchToEnglish" : "switchToArabic"));
      languageButton.title = uiT(currentLanguage() === "ar" ? "switchToEnglish" : "switchToArabic");
      muteButton.textContent = voiceReplies ? "🔊" : "🔇";
      muteButton.setAttribute("aria-pressed", String(voiceReplies));
      muteButton.setAttribute("aria-label", uiT(voiceReplies ? "muteSpeech" : "enableSpeech"));
      muteButton.title = uiT(voiceReplies ? "muteSpeech" : "enableSpeech");
      stopButton.textContent = "■";
      stopButton.setAttribute("aria-label", uiT("stop"));
      stopButton.title = uiT("stop");
      microphone.replaceChildren(iconSvg("mic"));
      microphone.setAttribute("aria-pressed", String(listening));
      microphone.setAttribute("aria-label", uiT("microphone"));
      microphone.title = uiT("microphone");
      attachButton.replaceChildren(iconSvg("camera"));
      attachButton.setAttribute("aria-label", chatT("attachPhoto"));
      attachButton.title = chatT("attachPhoto");
      imageInput.setAttribute("aria-label", chatT("attachPhoto"));
      removeAttachment.setAttribute("aria-label", chatT("removeAttachment"));
      attachmentImage.alt = chatT("photoPreview");
      imageKindSelect.setAttribute("aria-label", chatT("photoType"));
      imageKindSelect.options[0].textContent = chatT("medicineLabelPhoto");
      imageKindSelect.options[1].textContent = chatT("storeProductPhoto");
      if (selectedImageFile) attachmentLabel.textContent = `${chatT(imageKindSelect.value === "store" ? "storePhotoReady" : "medicinePhotoReady")} · ${chatT("imageProviderNotice")}`;
      send.replaceChildren(iconSvg("send"));
      send.setAttribute("aria-label", uiT("send"));
      send.title = uiT("send");
      input.placeholder = uiT("placeholder");
      composerNote.textContent = uiT("composerNote");
      privacy.textContent = chatT("agent.consent");
      emergencyLink.textContent = chatT("agent.emergency");
      informationButton.setAttribute("aria-label", chatT("agent.privacy"));
      informationButton.title = chatT("agent.privacy");
      newChat.textContent = chatT("agent.new");
      historyButton.textContent = chatT("agent.history");
      saveChat.textContent = savedConversationId ? chatT("agent.saved") : chatT("agent.save");
      saveChat.title = chatT("agent.saveNotice");
      transcript.setAttribute("aria-label", uiT("conversation"));
      const start = transcript.querySelector("[data-widget-welcome]");
      if (start) fillQuickActions(start);
      upgrade.textContent = uiT("upgrade");
      urgentHelp.textContent = chatT("agent.emergency");
      renderQuota();
      if (transcript.childElementCount === 0) addWelcomeMessage();
      state(host.dataset.state || "idle");
    }
    function addWelcomeMessage() {
      const start = make("section", "nabda-assistant__start");
      start.dataset.widgetWelcome = "true";
      fillQuickActions(start);
      transcript.append(start);
    }
    function fillQuickActions(start) {
      const heading = make("h3", "nabda-assistant__start-title", chatT("startTitle"));
      const accountRole = String(window.CarePlusServerAccount?.role || "user").toLowerCase();
      const role = ["doctor", "nurse", "pharmacy", "admin"].includes(accountRole) ? accountRole : "user";
      const grid = make("div", "nabda-assistant__quick-grid");
      const shortcuts = make("div", "nabda-assistant__quick-shortcuts");
      const icons = { appointments: "calendar", homeCare: "heart", quickPharmacy: "pharmacy", store: "store", orders: "clipboard",
        quickHours: "clock", quickEarnings: "wallet", quickNotifications: "bell", quickRequests: "clipboard",
        quickServices: "heart", quickInventory: "grid", quickPharmacyOrders: "clipboard", quickSales: "chart",
        quickStats: "chart", quickApplications: "check", quickFinance: "wallet", quickContacts: "mail" };
      for (const [index, [key, command]] of (quickActions[role] || quickActions.user).entries()) {
        const button = make("button", index < 4 ? "nabda-assistant__quick-card" : "nabda-assistant__quick-chip");
        button.type = "button";
        button.dataset.quickAction = key;
        const icon = make("span", "nabda-assistant__quick-icon");
        icon.setAttribute("aria-hidden", "true");
        icon.append(iconSvg(icons[key] || "grid"));
        const label = make("span", "nabda-assistant__quick-label", chatT("agent." + key));
        button.append(icon, label);
        button.addEventListener("click", () => submit(command, label.textContent));
        (index < 4 ? grid : shortcuts).append(button);
      }
      start.replaceChildren(heading, grid, shortcuts);
    }
    // The widget can initialize before the authenticated account has loaded.
    Promise.resolve(window.CarePlusPending).then(() => {
      const start = transcript.querySelector("[data-widget-welcome]");
      if (start) fillQuickActions(start);
    }).catch(() => {});
    function addFeedback(row, requestId) {
      const controls = make("div", "nabda-assistant__feedback");
      controls.append(make("span", "", chatT("agent.feedback")));
      for (const [key, helpful] of [["yes", true], ["no", false]]) {
        const button = make("button", "nabda-assistant__action-button", chatT(`agent.${key}`));
        button.type = "button";
        button.addEventListener("click", async () => {
          try {
            await window.CarePlusApi.request("/api/ai/feedback", { method: "POST", body: { requestId, helpful } });
            controls.replaceChildren(make("span", "", chatT("agent.rated")));
          } catch { controls.append(make("span", "", chatT("agent.unavailable"))); }
        });
        controls.append(button);
      }
      row.append(controls);
    }
    function resetConversation() {
      conversationKey = randomRequestId();
      savedConversationId = null;
      transcript.replaceChildren();
      historyList.replaceChildren();
      historyList.hidden = true;
      clearSelectedImage();
      addWelcomeMessage();
      updateLabels();
    }
    newChat.addEventListener("click", () => { if (!busy) resetConversation(); });
    saveChat.addEventListener("click", async () => {
      if (busy || savedConversationId || !window.confirm(chatT("agent.saveNotice"))) return;
      try {
        const saved = await window.CarePlusApi.request("/api/ai/history", { method: "POST", body: { consent: true, conversationKey } });
        savedConversationId = saved.id;
        updateLabels();
      } catch { notices.replaceChildren(make("p", "nabda-assistant__notice", chatT("agent.unavailable"))); }
    });
    historyButton.addEventListener("click", async () => {
      if (busy) return;
      if (!historyList.hidden) { historyList.hidden = true; return; }
      try {
        const entries = await window.CarePlusApi.request("/api/ai/history");
        historyList.replaceChildren();
        historyList.hidden = false;
        if (!entries.length) historyList.append(make("p", "", chatT("agent.empty")));
        for (const entry of entries) {
          const row = make("div", "nabda-assistant__history-row");
          const open = make("button", "nabda-assistant__action-button", `${chatT("agent.conversation")} · ${dateFormat(entry.updatedAt || entry.createdAt)}`);
          open.type = "button";
          open.addEventListener("click", async () => {
            try {
              const turns = await window.CarePlusApi.request(`/api/ai/history/${Number(entry.id)}`);
              resetConversation();
              savedConversationId = Number(entry.id);
              transcript.replaceChildren();
              for (const turn of turns) if (turn.role === "user" || turn.role === "assistant") addMessage(turn.role, turn.content);
              if (!turns.length) addWelcomeMessage();
              updateLabels();
            } catch { notices.replaceChildren(make("p", "nabda-assistant__notice", chatT("agent.unavailable"))); }
          });
          const remove = make("button", "nabda-assistant__action-button", chatT("agent.delete"));
          remove.type = "button";
          remove.addEventListener("click", async () => {
            if (!window.confirm(chatT("agent.deleteConfirm"))) return;
            try {
              await window.CarePlusApi.request(`/api/ai/history/${Number(entry.id)}`, { method: "DELETE" });
              if (savedConversationId === Number(entry.id)) resetConversation();
              else row.remove();
            } catch { notices.replaceChildren(make("p", "nabda-assistant__notice", chatT("agent.unavailable"))); }
          });
          row.append(open, remove);
          historyList.append(row);
        }
      } catch { notices.replaceChildren(make("p", "nabda-assistant__notice", chatT("agent.unavailable"))); }
    });
    function addMessage(role, message, action, imageUrl) {
      const row = make("article", `nabda-assistant__message nabda-assistant__message--${role}`);
      row.dir = "auto";
      if (imageUrl) {
        const image = make("img", "nabda-assistant__message-image");
        image.src = imageUrl;
        image.alt = chatT("photoSent");
        image.loading = "lazy";
        row.append(image);
      }
      if (message) {
        // Care service cards already show the list; keep only the introduction
        // in the chat bubble so the same services are not announced twice.
        const shownMessage = action?.type === "CareServices" && Array.isArray(action.records) && action.records.length
          ? message.split("\n")[0] : message;
        const bubble = make("p", "nabda-assistant__bubble", shownMessage);
        bubble.dir = "auto";
        row.append(bubble);
      }
      if (action && typeof action.href === "string") {
        try {
          const destination = new URL(action.href, location.origin);
          if (destination.origin === location.origin && !action.href.startsWith("//")) {
            const link = make("a", "nabda-assistant__action", action.label || destination.pathname);
            link.href = destination.pathname + destination.search + destination.hash;
            row.append(link);
          }
        } catch { /* Ignore malformed or external action links. */ }
      }
      appendActionContent(row, action);
      transcript.append(row);
      transcript.scrollTop = transcript.scrollHeight;
      return row;
    }
    function appendActionContent(row, action) {
      if (!action || typeof action !== "object") return;
      const cards = make("div", "nabda-assistant__action-cards");
      const locale = currentLanguage() === "ar" ? "ar-JO-u-nu-latn" : "en-JO";
      const formatMoney = amount => new Intl.NumberFormat(locale, { style: "currency", currency: "JOD", minimumFractionDigits: 2 }).format(amount);
      const calendarDate = value => {
        const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
        return match ? new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" })
          .format(new Date(Date.UTC(+match[1], +match[2] - 1, +match[3], 12))) : String(value || "");
      };
      const clockTime = value => {
        const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(String(value || ""));
        return match ? new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", timeZone: "UTC" })
          .format(new Date(Date.UTC(2000, 0, 1, +match[1], +match[2]))) : String(value || "");
      };
      const localOrderStatus = value => {
        const stateKey = ({
          "pending": "pending", "accepted": "accepted", "confirmed": "confirmed", "preparing": "preparing",
          "processing": "processing", "out for delivery": "outForDelivery", "ready for pickup": "readyForPickup",
          "delivered": "delivered", "completed": "completed", "cancelled": "cancelled", "canceled": "cancelled",
          "not started": "notStarted", "requested": "requested"
        })[String(value || "").trim().toLowerCase()];
        return stateKey ? chatT(`orderStatuses.${stateKey}`) : String(value || "");
      };
      if (action.type === "OpenNotification" && Number.isInteger(Number(action.id))) {
        const area = make("div", "nabda-assistant__product-actions");
        const button = make("button", "nabda-assistant__action-button", chatT("agent.openNotification"));
        button.type = "button";
        async function openSelected(recordId) {
          button.disabled = true;
          try {
            const suffix = Number.isInteger(recordId) ? "?recordId=" + recordId : "";
            const result = await window.CarePlusApi.request("/api/user/notifications/" + Number(action.id) + "/open" + suffix, { method: "POST", body: {} });
            window.CarePlusData?.refresh?.().catch(() => {});
            if (result.available && result.href && new URL(result.href, location.origin).origin === location.origin) {
              location.assign(result.href);
              return;
            }
            area.replaceChildren();
            if (Array.isArray(result.choices) && result.choices.length) {
              for (const choice of result.choices) {
                const pick = make("button", "nabda-assistant__action-button", "#" + Number(choice.id));
                pick.type = "button";
                pick.addEventListener("click", () => openSelected(Number(choice.id)));
                area.append(pick);
              }
            } else area.append(make("span", "", chatLanguage === "ar" ? "السجل المرتبط غير متاح." : "The related record is unavailable."));
          } catch {
            area.append(make("span", "", chatLanguage === "ar" ? "تعذر فتح السجل." : "The record could not be opened."));
          } finally { button.disabled = false; }
        }
        button.addEventListener("click", () => openSelected());
        area.append(button); cards.append(area);
      } else if (action.type === "Notifications" && Array.isArray(action.records)) {
        for (const note of action.records) {
          const card = make("section", "nabda-assistant__doctor-card");
          const time = new Date(/(?:Z|[+-]\d\d:\d\d)$/i.test(note.createdAt) ? note.createdAt : note.createdAt + "Z");
          const date = Number.isNaN(time.getTime()) ? "" : new Intl.DateTimeFormat(chatLanguage === "ar" ? "ar-JO-u-nu-latn" : "en-GB",
            { timeZone: "Asia/Amman", dateStyle: "medium", timeStyle: "short" }).format(time);
          card.append(make("strong", "", note.title), make("span", "", note.message),
            make("span", "", [date, chatT(note.isRead ? "agent.notificationRead" : "agent.notificationUnread")].filter(Boolean).join(" · ")));
          const open = make("button", "nabda-assistant__action-button", chatT("agent.openNotification"));
          open.type = "button";
          const choices = make("div", "nabda-assistant__product-actions");
          async function openRecord(recordId) {
            open.disabled = true;
            choices.replaceChildren();
            try {
              const suffix = Number.isInteger(recordId) ? "?recordId=" + recordId : "";
              const result = await window.CarePlusApi.request("/api/user/notifications/" + Number(note.id) + "/open" + suffix, { method: "POST", body: {} });
              window.CarePlusData?.refresh?.().catch(() => {});
              if (result.available && result.href && new URL(result.href, location.origin).origin === location.origin) {
                location.assign(result.href);
                return;
              }
              if (Array.isArray(result.choices) && result.choices.length) {
                choices.append(make("span", "", chatT("agent.notificationChoose")));
                for (const choice of result.choices) {
                  const created = new Date(String(choice.createdAt || "").replace(/Z?$/, "Z"));
                  const when = Number.isNaN(created.getTime()) ? "" : new Intl.DateTimeFormat(locale, {
                    timeZone: "Asia/Amman", dateStyle: "short", timeStyle: "short"
                  }).format(created);
                  const button = make("button", "nabda-assistant__action-button",
                    ["#" + Number(choice.id), localOrderStatus(choice.status), when].filter(Boolean).join(" · "));
                  button.type = "button";
                  button.addEventListener("click", () => openRecord(Number(choice.id)));
                  choices.append(button);
                }
              } else choices.append(make("span", "", chatT("agent.notificationUnavailable")));
            } catch { choices.append(make("span", "", chatT("agent.notificationOpenError"))); }
            finally { open.disabled = false; }
          }
          open.addEventListener("click", () => openRecord());
          card.addEventListener("click", event => { if (!event.target.closest("button, a")) open.click(); });
          card.append(open, choices); cards.append(card);
        }
      } else if (action.type === "PharmacyDelivery" && action.delivery) {
        const d = action.delivery;
        const card = make("section", "nabda-assistant__doctor-card");
        card.append(make("strong", "", (chatLanguage === "ar" ? "توصيل الطلب" : "Order delivery") + " #" + Number(d.id)),
          make("span", "", d.address || ""));
        for (const value of [d.category, d.distance, d.fee]) if (value) card.append(make("span", "", value));
        try {
          const map = new URL(d.mapUrl);
          if (map.protocol === "https:" && map.hostname === "www.google.com" && map.pathname === "/maps/search/") {
            const link = make("a", "nabda-assistant__action-button", chatLanguage === "ar" ? "فتح موقع التوصيل" : "Open delivery map");
            link.href = map.href; link.target = "_blank"; link.rel = "noopener noreferrer"; card.append(link);
          }
        } catch { /* GPS is optional. */ }
        cards.append(card);
      } else if (action.type === "NurseVisitLocation" && action.visit) {
        const visit = action.visit;
        const card = make("section", "nabda-assistant__doctor-card");
        card.append(make("strong", "", (chatLanguage === "ar" ? "موقع الزيارة" : "Visit location") + " #" + Number(visit.id)),
          make("span", "", visit.locationType || ""), make("span", "", visit.address || ""));
        try {
          const map = new URL(visit.mapUrl);
          if (map.protocol === "https:" && map.hostname === "www.google.com" && map.pathname === "/maps/search/") {
            const link = make("a", "nabda-assistant__action-button", chatLanguage === "ar" ? "فتح الموقع على الخريطة" : "Open location on map");
            link.href = map.href; link.target = "_blank"; link.rel = "noopener noreferrer";
            card.append(link);
          }
        } catch { /* No stored location available. */ }
        cards.append(card);
      } else if (action.type === "ContactDraftSelection" && Array.isArray(action.records)) {
        for (const record of action.records) {
          const id = Number(record.id);
          if (!Number.isInteger(id) || id <= 0) continue;
          const choice = make("button", "nabda-assistant__action-button", record.title || "#" + id);
          choice.type = "button";
          choice.addEventListener("click", () => submit("contact-draft:" + id, record.title || "#" + id));
          cards.append(choice);
        }
      } else if (action.type === "WorkspaceSelection" && Array.isArray(action.records)) {
        const operation = action.operation === "reject" ? "reject" : "accept";
        const entity = ["appointment", "request", "order"].includes(action.entity) ? action.entity : null;
        if (!entity) return;
        for (const record of action.records) {
          const id = Number(record.id);
          if (!Number.isSafeInteger(id) || id <= 0) continue;
          const card = make("section", "nabda-assistant__doctor-card");
          card.append(make("strong", "", record.title || "#" + id));
          for (const line of record.lines || []) if (line) card.append(make("span", "", String(line)));
          const label = chatLanguage === "ar" ? (operation === "reject" ? "اختيار للرفض" : "اختيار للقبول") :
            (operation === "reject" ? "Select to reject" : "Select to accept");
          const select = make("button", "nabda-assistant__action-button", label);
          select.type = "button";
          select.addEventListener("click", () => submit(operation + " " + entity + " " + id, label + " #" + id));
          card.append(select); cards.append(card);
        }
      } else if (action.type === "WorkspaceRecords" && Array.isArray(action.records)) {
        for (const record of action.records) {
          const card = make("section", "nabda-assistant__doctor-card");
          card.append(make("strong", "", record.title || ""));
          for (const line of Array.isArray(record.lines) ? record.lines : [])
            if (line) card.append(make("span", "", String(line)));
          cards.append(card);
        }
      } else if (action.type === "BookingStatuses") {
        for (const [key, type, title] of [["appointments", "MyAppointments", chatT("agent.appointments")],
          ["careRequests", "MyCareRequests", chatT("agent.homeCare")]]) {
          if (!Array.isArray(action[key]) || !action[key].length) continue;
          cards.append(make("strong", "", title));
          appendActionContent(cards, { type, records: action[key] });
        }
      } else if (action.type === "SearchDoctors" && Array.isArray(action.doctors)) {
        for (const doctor of action.doctors) {
          const doctorId = Number(doctor.doctorID ?? doctor.doctorId);
          if (!Number.isInteger(doctorId) || doctorId <= 0) continue;
          const card = make("section", "nabda-assistant__doctor-card");
          const name = make("strong", "nabda-assistant__doctor-name", doctor.doctorName || "");
          const details = make("span", "nabda-assistant__doctor-meta", doctor.specialtyName || "");
          name.dir = "auto";
          details.dir = "auto";
          const feeValue = Number(doctor.consultationFee);
          const fee = Number.isFinite(feeValue)
            ? new Intl.NumberFormat(locale, { style: "currency", currency: "JOD", minimumFractionDigits: 2 }).format(feeValue)
            : "";
          const feeNode = make("span", "nabda-assistant__doctor-fee", fee);
          feeNode.dir = "ltr";
          const choose = make("button", "nabda-assistant__action-button", chatLanguage === "ar" ? "اختيار الطبيب" : "Choose doctor");
          choose.type = "button";
          choose.addEventListener("click", () => submit(`doctor ${doctorId}`, chatLanguage === "ar" ? `اختيار د. ${doctor.doctorName}` : `Choose Dr. ${doctor.doctorName}`));
          card.append(name, details, feeNode, choose);
          if (doctor.clinicAddress || doctor.clinicName)
            card.insertBefore(make("span", "nabda-assistant__doctor-meta", doctor.clinicAddress || doctor.clinicName), choose);
          cards.append(card);
        }
      } else if (action.type === "AppointmentAvailability" && Array.isArray(action.dates)) {
        for (const day of action.dates) {
          if (typeof day?.date !== "string" || !Array.isArray(day.slots)) continue;
          const group = make("section", "nabda-assistant__slot-day");
          const [year, month, date] = day.date.split("-").map(Number);
          const dateLabel = new Intl.DateTimeFormat(locale, { timeZone: "Asia/Amman", dateStyle: "medium" })
            .format(new Date(Date.UTC(year, month - 1, date, 9)));
          const dateHeading = make("strong", "nabda-assistant__slot-date", dateLabel);
          dateHeading.dir = "auto";
          group.append(dateHeading);
          const times = make("div", "nabda-assistant__slot-times");
          for (const slot of day.slots) {
            if (typeof slot !== "string" || !/^\d{1,2}:\d{2}$/.test(slot)) continue;
            const button = make("button", "nabda-assistant__action-button nabda-assistant__slot-button", slot);
            button.type = "button";
            button.addEventListener("click", () => submit(`slot ${day.date} ${slot}`, `${dateLabel} · ${slot}`));
            times.append(button);
          }
          group.append(times);
          cards.append(group);
        }
        if (action.showMore) {
          const more = make("button", "nabda-assistant__action-button nabda-assistant__more-dates", chatLanguage === "ar" ? "عرض مواعيد أكثر" : "Show more dates");
          more.type = "button";
          more.addEventListener("click", () => submit("show more dates", more.textContent));
          cards.append(more);
        }
      } else if (action.type === "ConfirmationRequired") {
        if (Array.isArray(action.records)) {
          for (const record of action.records) {
            const card = make("section", "nabda-assistant__doctor-card");
            card.append(make("strong", "", record.title || ""));
            for (const line of Array.isArray(record.lines) ? record.lines : [])
              if (line) card.append(make("span", "", String(line)));
            cards.append(card);
          }
        }
        const confirm = make("button", "nabda-assistant__action-button nabda-assistant__confirm-button", chatT("agent.confirm"));
        confirm.type = "button";
        confirm.addEventListener("click", () => submit(chatLanguage === "ar" ? "أكد" : "confirm", confirm.textContent));
        const cancel = make("button", "nabda-assistant__action-button nabda-assistant__cancel-button", chatLanguage === "ar" ? "إلغاء" : "Cancel");
        cancel.type = "button";
        cancel.addEventListener("click", () => submit(chatLanguage === "ar" ? "إلغاء" : "cancel", cancel.textContent));
        cards.append(confirm, cancel);
      } else if (action.type === "Products" && Array.isArray(action.records)) {
        for (const product of action.records) {
          const productId = Number(product.id);
          if (!Number.isInteger(productId) || productId <= 0) continue;
          const card = make("section", "nabda-assistant__product-card");
          const image = make("img", "nabda-assistant__product-image");
          const fallbackImage = "/images/store/products/image-unavailable.svg";
          image.src = typeof product.image === "string" && product.image.startsWith("/") && !product.image.startsWith("//")
            ? product.image : fallbackImage;
          image.alt = "";
          image.loading = "lazy";
          image.addEventListener("error", () => { if (!image.src.endsWith(fallbackImage)) image.src = fallbackImage; });
          card.append(image);
          const title = make("strong", "nabda-assistant__product-name", product.name || "");
          title.dir = "auto";
          const details = make("p", "nabda-assistant__product-description", product.description || "");
          details.dir = "auto";
          const priceValue = Number(product.price);
          const price = Number.isFinite(priceValue)
            ? new Intl.NumberFormat(locale, { style: "currency", currency: "JOD", minimumFractionDigits: 2 }).format(priceValue)
            : "";
          const stock = Number(product.quantity);
          const stockLabel = product.inStock
            ? chatT("stockAvailable", { count: new Intl.NumberFormat(locale).format(Number.isFinite(stock) ? stock : 0) })
            : chatT("outOfStock");
          const meta = make("div", "nabda-assistant__product-meta");
          const priceNode = make("strong", "nabda-assistant__product-price", price);
          priceNode.dir = "ltr";
          meta.append(make("span", product.inStock ? "nabda-assistant__stock" : "nabda-assistant__stock is-out", stockLabel), priceNode);
          const controls = make("div", "nabda-assistant__product-actions");
          const quantity = make("input", "nabda-assistant__quantity");
          quantity.type = "number";
          quantity.min = "1";
          quantity.max = String(Math.max(1, Math.min(100, stock || 1)));
          quantity.value = "1";
          quantity.setAttribute("aria-label", chatT("agent.quantity"));
          const detail = make("a", "nabda-assistant__action-button", chatT("agent.details"));
          detail.href = `/Store/Index?productId=${productId}`;
          const add = make("button", "nabda-assistant__action-button", chatT("addToCart"));
          add.type = "button";
          add.disabled = !product.inStock;
          add.addEventListener("click", () => {
            if (!quantity.reportValidity()) return;
            submit(`widget:cart:${productId}:${Number(quantity.value)}`, `${add.textContent}: ${product.name} × ${quantity.value}`);
          });
          const favorite = make("button", "nabda-assistant__action-button nabda-assistant__favorite-button", chatT("addToFavorites"));
          favorite.type = "button";
          favorite.addEventListener("click", () => submit(`widget:favorite:${productId}`, `${favorite.textContent}: ${product.name}`));
          const similar = make("button", "nabda-assistant__action-button", chatT("agent.similar"));
          similar.type = "button";
          similar.addEventListener("click", () => submit(`widget:similar:${productId}`, `${similar.textContent}: ${product.name}`));
          controls.append(detail, quantity, add, favorite, similar);
          card.append(title, details, meta, controls);
          cards.append(card);
        }
      } else if (action.type === "CareSchedule") {
        const form = make("form", "nabda-assistant__reference-card");
        const fields = {};
        for (const [key, type] of [["date", "date"], ["time", "time"], ["hours", "number"]]) {
          const label = make("label", "nabda-assistant__consent");
          const input = make("input", "nabda-assistant__input");
          input.type = type;
          input.required = true;
          if (key === "hours") { input.min = "1"; input.max = "24"; input.value = "1"; }
          fields[key] = input;
          label.append(make("span", "", chatT("agent." + key)), input);
          form.append(label);
        }
        const next = make("button", "nabda-assistant__action-button", chatT("agent.continue"));
        next.type = "submit";
        form.append(next);
        form.addEventListener("submit", event => {
          event.preventDefault();
          const value = fields.date.value + " " + fields.time.value + " " + fields.hours.value;
          submit(value, value);
        });
        cards.append(form);
      } else if (action.type === "CareNurses" && Array.isArray(action.records)) {
        for (const nurse of action.records) {
          const id = Number(nurse.nurseId);
          if (!Number.isInteger(id) || id <= 0) continue;
          const card = make("section", "nabda-assistant__doctor-card");
          card.append(make("strong", "", nurse.name || ""), make("span", "", formatMoney(nurse.totalPrice)));
          const choose = make("button", "nabda-assistant__action-button", chatT("agent.choose"));
          choose.type = "button";
          choose.addEventListener("click", () => submit("nurse " + id, nurse.name));
          card.append(choose);
          cards.append(card);
        }
      } else if (action.type === "CareInput") {
        const form = make("form", "nabda-assistant__reference-card");
        const field = action.field === "recipient" ? "recipient" : "address";
        const input = make("input", "nabda-assistant__input");
        input.required = true;
        input.minLength = field === "recipient" ? 2 : 5;
        input.maxLength = field === "recipient" ? 150 : 700;
        input.placeholder = chatT("agent." + field);
        input.setAttribute("aria-label", input.placeholder);
        const next = make("button", "nabda-assistant__action-button", chatT("agent.continue"));
        next.type = "submit";
        form.append(input, next);
        form.addEventListener("submit", event => {
          event.preventDefault();
          const prefix = field === "recipient" ? "name:" : "address:";
          submit(prefix + input.value.trim(), input.value.trim());
        });
        cards.append(form);
      } else if (action.type === "PharmacyQuery" || action.type === "PharmacySearch") {
        const panel = make("section", "nabda-assistant__reference-card");
        const results = make("div", "nabda-assistant__action-cards");
        let medicine = action.medicine || "";
        let area = action.area || "";
        let coordinates = null;
        const maximumAccuracyMeters = 10000;
        const maximumAgeMs = 120000;
        const validPosition = position => {
          const { latitude, longitude, accuracy } = position.coords;
          return Number.isFinite(latitude) && Math.abs(latitude) <= 90 &&
            Number.isFinite(longitude) && Math.abs(longitude) <= 180 &&
            Number.isFinite(accuracy) && accuracy > 0 && accuracy <= maximumAccuracyMeters &&
            Number.isFinite(position.timestamp) && Date.now() - position.timestamp <= maximumAgeMs &&
            position.timestamp <= Date.now() + 30000;
        };
        function clearLocation() {
          coordinates = null;
          if (sort.value === "distance") sort.value = "name";
        }
        function showPharmacies(result) {
          results.replaceChildren();
          for (const pharmacy of result?.pharmacies || []) {
            const card = make("section", "nabda-assistant__doctor-card");
            card.append(make("strong", "", pharmacy.name || ""), make("span", "", pharmacy.address || ""),
              make("span", "", chatT("agent." + (pharmacy.open ? "open" : "closed"))));
            if (Number.isFinite(pharmacy.distanceKm))
              card.append(make("span", "", new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(pharmacy.distanceKm) + " km"));
            else if (pharmacy.cityOnly)
              card.append(make("span", "", chatT("agent.pharmacyCityOnly")));
            const ids = new Set(pharmacy.matchedMedicineIds || []);
            for (const item of pharmacy.medicines || []) if (ids.has(item.id)) {
              card.append(make("span", "", item.name + " · " + formatMoney(item.price) + " · " + item.quantity));
            }
            const link = make("a", "nabda-assistant__action-button", chatT("agent.viewPharmacy"));
            link.href = "/Pharmacy/Search/Results?" + new URLSearchParams({ medicine, area, pharmacyId: pharmacy.id });
            card.append(link);
            results.append(card);
          }
          if (!results.childElementCount) results.append(make("p", "", chatT("agent.noResults")));
        }
        const form = make("form", "nabda-assistant__reference-card");
        const name = make("input", "nabda-assistant__input");
        name.value = medicine; name.required = true; name.maxLength = 150;
        name.placeholder = chatT("agent.labelName"); name.setAttribute("aria-label", name.placeholder);
        const areaInput = make("input", "nabda-assistant__input");
        areaInput.value = area; areaInput.maxLength = 120; areaInput.placeholder = chatT("agent.area");
        areaInput.setAttribute("aria-label", areaInput.placeholder);
        const cityOptions = make("datalist");
        cityOptions.id = "nabda-pharmacy-cities-" + randomRequestId();
        const cities = [["Amman", "عمان"], ["Irbid", "إربد"], ["Aqaba", "العقبة"], ["Zarqa", "الزرقاء"],
          ["Salt", "السلط"], ["Madaba", "مادبا"], ["Mafraq", "المفرق"], ["Ajloun", "عجلون"],
          ["Ramtha", "الرمثا"], ["Maan", "معان"]];
        for (const city of cities) {
          const option = make("option");
          option.value = city[currentLanguage() === "ar" ? 1 : 0];
          cityOptions.append(option);
        }
        areaInput.setAttribute("list", cityOptions.id);
        const sort = make("select", "nabda-assistant__input");
        sort.setAttribute("aria-label", chatT("agent.sort"));
        for (const key of ["name", "price", "distance", "availability"]) {
          const option = make("option", "", chatT("agent." + key));
          option.value = key; sort.append(option);
        }
        if (action.sort === "distance") sort.value = "distance";
        const radius = make("select", "nabda-assistant__input");
        radius.setAttribute("aria-label", chatT("agent.searchRadius"));
        for (const km of [5, 10, 15, 25, 50]) {
          const option = make("option", "", chatT("agent.radiusKm", { radius: km }));
          option.value = String(km); radius.append(option);
        }
        radius.value = [5, 10, 15, 25, 50].includes(Number(action.radiusKm)) ? String(action.radiusKm) : "15";
        const locationButton = make("button", "nabda-assistant__action-button", chatT("agent.location"));
        locationButton.type = "button";
        const search = make("button", "nabda-assistant__action-button", chatT("agent.continue"));
        search.type = "submit";
        const error = make("p", "nabda-assistant__notice");
        error.setAttribute("role", "status");
        error.setAttribute("aria-live", "polite");
        areaInput.addEventListener("input", () => {
          clearLocation();
          name.required = false;
          results.replaceChildren();
        });
        async function runSearch() {
          if (search.disabled) return;
          if (coordinates && !validPosition({ coords: coordinates, timestamp: coordinates.timestamp })) {
            clearLocation();
            error.textContent = chatT("agent.locationInaccurate");
            return;
          }
          if (sort.value === "distance" && !coordinates) {
            error.textContent = chatT("agent.locationRequired");
            return;
          }
          medicine = name.value.trim(); area = areaInput.value.trim();
          name.required = false;
          if (!coordinates && !area && !medicine) {
            error.textContent = chatT("agent.locationRequired");
            return;
          }
          if (!name.reportValidity()) return;
          search.disabled = true;
          locationButton.disabled = true;
          results.replaceChildren();
          error.textContent = chatT("agent.searchingPharmacies");
          try {
            const result = await window.CarePlusApi.request("/api/ai/pharmacy-search", { method: "POST",
              body: { medicine: medicine || null, area, sort: sort.value, latitude: coordinates?.latitude,
                longitude: coordinates?.longitude, locationConsent: !!coordinates,
                locationTimestamp: coordinates?.timestamp, accuracyMeters: coordinates?.accuracy,
                radiusKm: coordinates ? Number(radius.value) : null } });
            showPharmacies(result);
            error.textContent = chatT("agent.pharmacyResultCount", {
              count: result?.pharmacies?.length || 0,
              countFormatted: new Intl.NumberFormat(locale).format(result?.pharmacies?.length || 0)
            });
            if (Number.isFinite(result?.searchRadiusKm))
              error.textContent += " " + chatT("agent.pharmacyNearbyScope", { radius: result.searchRadiusKm });
            if (coordinates && coordinates.accuracy > 2000)
              error.textContent += " " + chatT("agent.locationApproximate", {
                accuracy: new Intl.NumberFormat(locale).format(Math.round(coordinates.accuracy))
              });
            results.scrollIntoView({ block: "nearest", behavior: "smooth" });
          } catch (requestError) {
            if (coordinates && requestError.status === 400) {
              clearLocation();
              error.textContent = chatT("agent.locationInaccurate");
            } else error.textContent = chatT("agent.unavailable");
          }
          finally { search.disabled = false; locationButton.disabled = false; }
        }
        locationButton.addEventListener("click", () => {
          if (search.disabled || locationButton.disabled) return;
          clearLocation();
          results.replaceChildren();
          if (!navigator.geolocation || !window.isSecureContext) {
            error.textContent = chatT(window.isSecureContext ? "agent.locationUnsupported" : "agent.locationSecureRequired");
            return;
          }
          locationButton.disabled = true;
          error.textContent = chatT("agent.locating");
          function failed(key) {
            clearLocation();
            locationButton.disabled = false;
            error.textContent = chatT(key);
          }
          function requestPosition(retry) {
            navigator.geolocation.getCurrentPosition(position => {
              if (!validPosition(position)) {
                if (!retry) { requestPosition(true); return; }
                failed("agent.locationInaccurate");
                return;
              }
              const { latitude, longitude, accuracy } = position.coords;
              coordinates = { latitude, longitude, accuracy, timestamp: Math.round(position.timestamp) };
              areaInput.value = "";
              sort.value = "distance";
              locationButton.disabled = false;
              error.textContent = chatT("agent.locationReady");
              void runSearch();
            }, locationError => {
              if (locationError.code === 1) { failed("agent.locationDenied"); return; }
              if (!retry) { requestPosition(true); return; }
              failed(locationError.code === 3 ? "agent.locationTimeout" : "agent.locationUnavailable");
            }, { enableHighAccuracy: !retry, maximumAge: 0, timeout: 12000 });
          }
          try { requestPosition(false); } catch { failed("agent.locationUnsupported"); }
        });
        name.required = false;
        form.addEventListener("submit", event => { event.preventDefault(); void runSearch(); });
        form.append(name, areaInput, cityOptions, sort, radius, make("small", "", chatT("agent.locationNotice")), locationButton, search, error);
        panel.append(form, results);
        cards.append(panel);
        if (action.result) showPharmacies(action.result);
      } else if (action.type === "MyAppointments" && Array.isArray(action.records)) {
        for (const appointment of action.records) {
          const id = Number(appointment.id), doctorId = Number(appointment.doctorId);
          if (!Number.isInteger(id) || id <= 0) continue;
          const card = make("section", "nabda-assistant__doctor-card");
          card.append(make("strong", "", appointment.doctor || ""), make("span", "", appointment.specialty || ""),
            make("span", "", [calendarDate(appointment.date), clockTime(appointment.time), localOrderStatus(appointment.status)].filter(Boolean).join(" · ")));
          const status = String(appointment.status || "").toLowerCase();
          if (["requested", "pending", "accepted", "confirmed"].includes(status)) {
            const cancel = make("button", "nabda-assistant__action-button", chatT("agent.cancel"));
            cancel.type = "button";
            cancel.addEventListener("click", () => submit("cancel appointment " + id, chatT("agent.cancel") + " #" + id));
            card.append(cancel);
          }
          if (Number.isInteger(doctorId) && doctorId > 0 && ["requested", "pending", "accepted"].includes(status)) {
            const date = make("input", "nabda-assistant__input");
            date.type = "date"; date.setAttribute("aria-label", chatT("agent.date"));
            const move = make("button", "nabda-assistant__action-button", chatT("agent.reschedule"));
            move.type = "button";
            const slots = make("div", "nabda-assistant__slot-times");
            move.addEventListener("click", async () => {
              if (!date.value) return;
              move.disabled = true;
              try {
                const result = await window.CarePlusApi.request("/api/appointments/availability?doctorId=" + doctorId + "&date=" + encodeURIComponent(date.value));
                slots.replaceChildren();
                for (const time of result.slots || []) {
                  const choose = make("button", "nabda-assistant__action-button", time);
                  choose.type = "button";
                  choose.addEventListener("click", () => submit("reschedule appointment " + id + " " + date.value + " " + time, date.value + " " + time));
                  slots.append(choose);
                }
                if (!slots.childElementCount) slots.append(make("span", "", chatT("agent.noResults")));
              } catch { slots.replaceChildren(make("span", "", chatT("agent.unavailable"))); }
              finally { move.disabled = false; }
            });
            card.append(date, move, slots);
          }
          cards.append(card);
        }
      } else if ((action.type === "CareServices" || action.type === "MyCareRequests") && Array.isArray(action.records)) {
        for (const record of action.records) {
          const card = make("section", "nabda-assistant__doctor-card");
          card.append(make("strong", "", record.name || record.service || ""),
            make("span", "", record.description || [calendarDate(record.date), clockTime(record.time), localOrderStatus(record.status)].filter(Boolean).join(" · ")));
          if (action.type === "CareServices") {
            const service = String(record.serviceKey || record.name || "").toLowerCase();
            const command = service === "home nursing visit" ? "home care" : service === "companion care visit" ? "hospital companion" : null;
            if (command) {
              const choose = make("button", "nabda-assistant__action-button", chatT("agent.choose"));
              choose.type = "button"; choose.addEventListener("click", () => submit(command, record.name));
              card.append(choose);
            }
          } else if (["pending", "requested", "accepted"].includes(String(record.status || "").toLowerCase()) && Number(record.id) > 0) {
            const cancel = make("button", "nabda-assistant__action-button", chatT("agent.cancel"));
            cancel.type = "button";
            cancel.addEventListener("click", () => submit("cancel care request " + record.id, chatT("agent.cancel") + " #" + record.id));
            card.append(cancel);
          }
          cards.append(card);
        }
      } else if (action.type === "MedicationReference") {
        const card = make("section", "nabda-assistant__reference-card");
        card.append(make("strong", "", chatT("agent.labelTitle")));
        if (action.name) {
          const candidate = make("p", "", chatT("agent.possibleName") + ": ");
          const nameText = make("bdi", "", action.name);
          candidate.append(nameText);
          if (action.strength) candidate.append(make("span", "", " · " + chatT("agent.strength") + ": "), make("bdi", "", action.strength));
          card.append(candidate);
        }
        const name = make("input", "nabda-assistant__input");
        name.value = action.name || "";
        name.maxLength = 150;
        name.placeholder = chatT("agent.labelName");
        name.setAttribute("aria-label", chatT("agent.labelName"));
        const label = make("p", "nabda-assistant__reference-notice", chatT("agent.labelConsent"));
        label.hidden = true;
        const search = make("button", "nabda-assistant__action-button", chatT("agent.labelSearch"));
        search.type = "button";
        search.hidden = true;
        const information = make("button", "nabda-assistant__action-button", chatT("agent.medicineInformation"));
        information.type = "button";
        const pharmacySearch = make("button", "nabda-assistant__action-button", chatT("agent.pharmacy"));
        pharmacySearch.type = "button";
        const results = make("div");
        results.hidden = true;
        const choices = make("div", "nabda-assistant__medicine-choices");
        choices.append(pharmacySearch, information);
        pharmacySearch.addEventListener("click", async () => {
          const value = name.value.trim();
          results.hidden = false;
          label.hidden = true;
          search.hidden = true;
          if (value.length < 2) { results.replaceChildren(make("p", "", chatT("agent.enterMedicineName"))); return; }
          pharmacySearch.disabled = true;
          results.replaceChildren(make("p", "", chatT("thinking")));
          try {
            const found = await window.CarePlusApi.request("/api/ai/pharmacy-search", {
              method: "POST", body: { medicine: value, locationConsent: false }
            });
            results.replaceChildren(make("p", "", chatT("agent.pharmacyPossible")));
            appendActionContent(results, { type: "PharmacySearch", medicine: value, result: found });
          } catch { results.replaceChildren(make("p", "", chatT("agent.unavailable"))); }
          finally { pharmacySearch.disabled = false; }
        });
        function showLabels(labels) {
            results.replaceChildren(make("p", "", labels.length ? chatT("agent.labelChoose") : chatT("agent.labelNone")));
            for (const item of labels) {
              const open = make("button", "nabda-assistant__action-button", `${chatT("agent.labelOpen")}: ${item.title}`);
              open.type = "button";
              open.addEventListener("click", async () => {
                open.disabled = true;
                try {
                  const detail = await window.CarePlusApi.request(`/api/ai/medication-labels/${encodeURIComponent(item.setId)}`);
                  const content = make("section", "nabda-assistant__reference-detail");
                  content.append(make("strong", "", detail.title), make("p", "", chatT("agent.labelNote")));
                  for (const [key, value] of [["ingredients", detail.ingredients?.join("; ")], ["indications", detail.indications],
                    ["adverse", detail.adverseReactions], ["whenToTake", detail.dosageAndAdministration],
                    ["contra", detail.contraindications], ["warnings", detail.warnings]]) {
                    if (value) content.append(make("strong", "", chatT(`agent.${key}`)), make("p", "", value));
                  }
                  if (!detail.dosageAndAdministration) content.append(make("strong", "", chatT("agent.whenToTake")), make("p", "", chatT("agent.timingNotListed")));
                  content.append(make("p", "nabda-assistant__reference-notice", chatT("agent.timingNote")));
                  const source = make("a", "nabda-assistant__action-button", chatT("agent.labelSource"));
                  source.href = detail.source;
                  source.target = "_blank";
                  source.rel = "noopener noreferrer";
                  const pharmacy = make("a", "nabda-assistant__action-button", chatT("agent.pharmacy"));
                  pharmacy.href = `/Pharmacy/Search/Results?medicine=${encodeURIComponent(name.value.trim())}`;
                  content.append(source, pharmacy);
                  results.replaceChildren(content);
                } catch { results.replaceChildren(make("p", "", chatT("agent.unavailable"))); }
                finally { open.disabled = false; }
              });
              results.append(open);
            }
        }
        search.addEventListener("click", async () => {
          if (name.value.trim().length < 2) { results.replaceChildren(make("p", "", chatT("agent.enterMedicineName"))); return; }
          search.disabled = true;
          try {
            const labels = await window.CarePlusApi.request("/api/ai/medication-labels", {
              method: "POST", body: { name: name.value.trim(), consent: true }
            });
            showLabels(labels);
          } catch { results.replaceChildren(make("p", "", chatT("agent.unavailable"))); }
          finally { search.disabled = false; }
        });
        information.addEventListener("click", () => {
          results.hidden = false;
          label.hidden = false;
          search.hidden = false;
          search.click();
        });
        card.append(name, choices, label, search, results);
        cards.append(card);
      } else if (action.type === "StoreOrders" && Array.isArray(action.records)) {
        for (const order of action.records) {
          const card = make("section", "nabda-assistant__order-card");
          const heading = make("div", "nabda-assistant__order-heading");
          const reference = make("strong", "nabda-assistant__order-reference", chatT("orderNo", { reference: order.reference || "" }));
          reference.dir = "ltr";
          const statusText = [order.status, order.deliveryStatus].filter(Boolean).map(localOrderStatus).join(" · ");
          heading.append(reference, make("span", "nabda-assistant__order-status", statusText));
          const placed = order.placedAt ? make("time", "nabda-assistant__order-date", dateFormat(order.placedAt)) : null;
          if (placed) heading.append(placed);
          card.append(heading);
          if (Array.isArray(order.items) && order.items.length) {
            const items = make("ul", "nabda-assistant__order-items");
            for (const item of order.items) items.append(make("li", "", `${item.name || ""} × ${Number(item.quantity) || 0}`));
            card.append(items);
          }
          cards.append(card);
        }
      } else if (action.type === "Cart" && action.data && Array.isArray(action.data.items)) {
        const card = make("section", "nabda-assistant__cart-card");
        for (const item of action.data.items) {
          const row = make("div", "nabda-assistant__cart-row");
          row.append(make("span", "", `${item.name || ""} × ${Number(item.quantity) || 0}`));
          const total = Number(item.total);
          row.append(make("strong", "", Number.isFinite(total) ? formatMoney(total) : ""));
          card.append(row);
        }
        const cartTotal = Number(action.data.total);
        card.append(make("strong", "nabda-assistant__cart-total", chatT("cartTotal", { amount: Number.isFinite(cartTotal) ? formatMoney(cartTotal) : "" })));
        cards.append(card);
      } else if (action.type === "CartUpdated") {
        const itemCount = Array.isArray(action.data?.items) ? action.data.items.length : 0;
        cards.append(make("span", "nabda-assistant__cart-updated", chatT("cartItems", { count: new Intl.NumberFormat(locale).format(itemCount) })));
      } else if (action.type === "FavoriteUpdated") {
        cards.append(make("span", "nabda-assistant__cart-updated", chatLanguage === "ar" ? "تم تحديث مفضلتك." : "Your favorites have been updated."));
      } else if (action.type === "AppointmentCreated" && Number.isInteger(action.appointmentId)) {
        const reference = chatLanguage === "ar" ? `رقم طلب الحجز: ${action.appointmentId}` : `Appointment request #${action.appointmentId}`;
        cards.append(make("span", "nabda-assistant__appointment-reference", reference));
      }
      if (cards.childElementCount) row.append(cards);
    }
    function limitReached() {
      return !!usage && !usage.unlimited && !usage.hasPaidAccess && Number(usage.freeRemaining) <= 0;
    }
    function renderQuota() {
      if (!signedIn || !allowedRole) {
        quota.hidden = true;
        upgrade.hidden = true;
        input.disabled = true;
        send.disabled = true;
        attachButton.disabled = true;
        imageInput.disabled = true;
        microphone.disabled = true;
        return;
      }
      quota.hidden = !!usage?.unlimited;
      if (!usage) quotaText.textContent = usageChecked ? uiT("unavailable") : uiT("loading");
      else if (usage.hasPaidAccess) quotaText.textContent = uiT("paidUntil", { date: dateFormat(usage.paidAccessExpiresAt) });
      else quotaText.textContent = (usage.paidAccessExpiresAt ? uiT("paidExpired") + " · " : "") + uiT("remaining", {
        count: Number(usage.freeRemaining),
        countFormatted: new Intl.NumberFormat(uiLanguage === "ar" ? "ar-JO-u-nu-latn" : "en-JO").format(usage.freeRemaining)
      });
      const exhausted = limitReached();
      upgrade.hidden = !exhausted;
      urgentHelp.hidden = !exhausted;
      quota.classList.toggle("is-exhausted", exhausted);
      input.disabled = busy || !usageChecked || !usage || !signedIn || !allowedRole || exhausted;
      send.disabled = input.disabled;
      attachButton.disabled = busy || !usageChecked || !usage || !signedIn || !allowedRole || exhausted;
      imageInput.disabled = attachButton.disabled;
      microphone.disabled = attachButton.disabled || !speechRecognitionAvailable;
    }
    async function refreshUsage() {
      try {
        usage = await window.CarePlusApi.request("/api/ai/usage");
        clearTimeout(usageExpiryTimer);
        if (usage.hasPaidAccess && usage.paidAccessExpiresAt) {
          const expires = String(usage.paidAccessExpiresAt);
          const utc = /(?:Z|[+-]\d\d:\d\d)$/i.test(expires) ? expires : expires + "Z";
          const delay = Date.parse(utc) - Date.now();
          if (Number.isFinite(delay)) usageExpiryTimer = setTimeout(refreshUsage, Math.max(30000, Math.min(delay + 1000, 86400000)));
        }
        signedIn = true;
        allowedRole = true;
        usageChecked = true;
        notices.replaceChildren();
        renderQuota();
      } catch (error) {
        usage = null;
        signedIn = error.status !== 401;
        allowedRole = error.status !== 403;
        usageChecked = true;
        notices.replaceChildren();
        if (error.status === 401) {
          const text = make("p", "nabda-assistant__notice", uiT("signIn"));
          const link = make("a", "nabda-assistant__sign-in", uiT("signInButton"));
          link.href = `/Auth/Login?returnTo=${encodeURIComponent(location.pathname + location.search + location.hash)}`;
          notices.append(text, link);
        } else if (error.status === 403) {
          notices.append(make("p", "nabda-assistant__notice", uiT("notAllowed")));
        } else {
          notices.append(make("p", "nabda-assistant__notice", uiT("unavailable")));
        }
        renderQuota();
      }
    }
    function setBusy(value) {
      busy = value;
      host.classList.toggle("is-busy", value);
      renderQuota();
      languageButton.disabled = value;
      attachButton.disabled = value || !usageChecked || !signedIn || !allowedRole || limitReached();
      imageInput.disabled = value || !usageChecked || !signedIn || !allowedRole || limitReached();
      imageKindSelect.disabled = value;
      microphone.disabled = value || !usageChecked || !speechRecognitionAvailable || !signedIn || !allowedRole || limitReached();
      input.disabled = value || !usageChecked || !usage || !signedIn || !allowedRole || limitReached();
      send.disabled = input.disabled;
    }
    function randomRequestId() {
      if (window.crypto?.randomUUID) return window.crypto.randomUUID();
      return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, char => {
        const random = Math.random() * 16 | 0;
        return (char === "x" ? random : (random & 3 | 8)).toString(16);
      });
    }
    function clearSelectedImage() {
      selectedImageFile = null;
      imageInput.value = "";
      imageKindSelect.value = "medicine";
      attachmentPreview.hidden = true;
      attachmentImage.removeAttribute("src");
      if (selectedImageUrl) URL.revokeObjectURL(selectedImageUrl);
      selectedImageUrl = null;
    }
    async function submit(message, displayMessage = message, imageFile = null) {
      const value = String(message || "").trim();
      const image = imageFile;
      const imageKind = imageKindSelect.value;
      if ((!value && !image) || busy || !signedIn || !allowedRole) return;
      const exhausted = limitReached();
      if (exhausted && value && !image) {
        try {
          const safety = await window.CarePlusApi.request("/api/ai/safety", {
            method: "POST", body: { message: value, language: currentLanguage() }
          });
          if (safety.emergency) {
            addMessage("user", displayMessage);
            addMessage("assistant", safety.message);
            input.value = "";
            return;
          }
        } catch { /* The emergency contact remains visible if the safety endpoint is unavailable. */ }
      }
      if (exhausted) { renderQuota(); return; }
      const requestId = randomRequestId();
      const transcriptImageUrl = image ? URL.createObjectURL(image) : null;
      if (transcriptImageUrl) transcriptImageUrls.add(transcriptImageUrl);
      addMessage("user", displayMessage || (image ? "" : value), null, transcriptImageUrl);
      input.value = "";
      setBusy(true);
      state("thinking");
      let answer = "";
      let imageSubmitted = false;
      try {
        let response;
        if (image) {
          const body = new FormData();
          body.append("Image", image, image.name || "product-photo");
          body.append("ImageKind", imageKind);
          body.append("Question", value || chatT(imageKind === "store" ? "storeImageQuestion" : "medicineImageQuestion"));
          body.append("RequestId", requestId);
          body.append("Language", currentLanguage());
          body.append("ConversationKey", conversationKey);
          body.append("Consent", "true");
          imageSubmitted = true;
          response = await window.CarePlusApi.request("/api/ai/widget-medicine-image", { method: "POST", body });
        } else {
          response = await window.CarePlusApi.request("/api/ai/widget-chat", {
            method: "POST",
            body: { message: value, requestId, language: currentLanguage(), conversationKey,
              savedConversationId, consent: true }
          });
        }
        answer = response.message || chatT("unavailable");
        if (response.action?.type === "CartUpdated" || response.action?.type === "FavoriteUpdated")
          window.dispatchEvent(new CustomEvent("careplus:store-tools-refresh"));
        if (Number.isInteger(response.freeRemaining)) {
          usage = { ...(usage || {}), freeRemaining: response.freeRemaining, hasPaidAccess: response.hasPaidAccess === true,
            paidAccessExpiresAt: usage?.paidAccessExpiresAt };
        }
        renderQuota();
        const replyRow = addMessage("assistant", answer, response.action);
        if (response.action?.type === "Navigation" && response.action.navigate === true) {
          const destination = new URL(response.action.href, location.origin);
          if (destination.origin === location.origin) location.assign(destination.href);
        }
        if (response.feedbackAvailable === true)
          addFeedback(replyRow, requestId);
        if (voiceReplies && speechOutputAvailable) {
          state("speaking");
          if (!speech.speak(answer, currentLanguage(), () => state("idle"))) state("idle");
        } else state("idle");
      } catch (error) {
        if (error.status === 400 && image) addMessage("assistant", chatT("imageInvalid"));
        else if (error.status === 402) {
          if (error.usage) usage = error.usage;
          else await refreshUsage();
          renderQuota();
          addMessage("assistant", chatT("limit"));
        } else if (error.status === 429) addMessage("assistant", chatT("tooMany"));
        else addMessage("assistant", error.status === 401 ? chatT("signIn") : chatT("unavailable"));
        state("idle");
      } finally {
        if (imageSubmitted) clearSelectedImage();
        setBusy(false);
        input.focus();
      }
    }
    function stopVoice() {
      cancelListening = true;
      listening = false;
      microphone.setAttribute("aria-pressed", "false");
      finalVoiceText = "";
      speech.stop();
      speech.cancel();
      host.classList.remove("is-speaking");
      state("idle");
    }
    function toggleListening() {
      if (!speechRecognitionAvailable) {
        notices.replaceChildren(make("p", "nabda-assistant__notice", uiT("voiceUnsupported")));
        return;
      }
      if (listening) { stopVoice(); return; }
      if (busy) return;
      cancelListening = false;
      finalVoiceText = "";
      input.value = "";
      listening = true;
      microphone.setAttribute("aria-pressed", "true");
      state("listening");
      try {
        speech.start({ language: currentLanguage(),
          onText: (interim, final) => {
            finalVoiceText += final;
            input.value = (finalVoiceText + (interim ? ` ${interim}` : "")).trim();
          },
          onError: code => {
            if (code === "not-allowed" || code === "service-not-allowed") notices.replaceChildren(make("p", "nabda-assistant__notice", uiT("voicePermission")));
            else if (code !== "aborted") notices.replaceChildren(make("p", "nabda-assistant__notice", uiT("voiceError")));
          },
          onEnd: () => {
            listening = false;
            microphone.setAttribute("aria-pressed", "false");
            speech.recognition = null;
            if (cancelListening) { state("idle"); return; }
            const recognized = finalVoiceText.trim();
            if (recognized) submit(recognized);
            else state("idle");
          }
        });
      } catch {
        listening = false;
        microphone.setAttribute("aria-pressed", "false");
        state("idle");
        notices.replaceChildren(make("p", "nabda-assistant__notice", uiT("voicePermission")));
      }
    }

    launcher.addEventListener("click", async () => {
      opened = !opened;
      panel.hidden = !opened;
      launcher.setAttribute("aria-expanded", String(opened));
      launcher.setAttribute("aria-label", uiT(opened ? "close" : "open"));
      host.classList.toggle("is-open", opened);
      if (opened) {
        if (transcript.childElementCount === 0) addWelcomeMessage();
        await refreshUsage();
        input.focus();
      } else stopVoice();
    });
    window.addEventListener("focus", () => { if (opened) void refreshUsage(); });
    document.addEventListener("visibilitychange", () => { if (opened && !document.hidden) void refreshUsage(); });
    function showInformation(visible) {
      information.hidden = !visible;
      informationButton.setAttribute("aria-expanded", String(visible));
    }
    informationButton.addEventListener("click", () => showInformation(information.hidden));
    panel.addEventListener("keydown", event => {
      if (event.key === "Escape" && !information.hidden) {
        showInformation(false);
        informationButton.focus();
        event.stopPropagation();
      }
    });
    closeButton.addEventListener("click", () => { showInformation(false); launcher.click(); });
    languageButton.addEventListener("click", () => {
      stopVoice();
      chatLanguageManuallySet = true;
      chatLanguage = currentLanguage() === "ar" ? "en" : "ar";
      updateLabels();
    });
    muteButton.addEventListener("click", () => {
      voiceReplies = !voiceReplies;
      if (!voiceReplies) speech.cancel();
      updateLabels();
    });
    stopButton.addEventListener("click", stopVoice);
    microphone.addEventListener("click", toggleListening);
    attachButton.addEventListener("click", () => imageInput.click());
    imageInput.addEventListener("change", () => {
      const image = imageInput.files?.[0];
      if (!image) return;
      const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
      if (!allowedTypes.includes(image.type) || image.size <= 0 || image.size > 5 * 1024 * 1024) {
        clearSelectedImage();
        notices.replaceChildren(make("p", "nabda-assistant__notice", chatT("imageInvalid")));
        return;
      }
      if (selectedImageUrl) URL.revokeObjectURL(selectedImageUrl);
      selectedImageFile = image;
      selectedImageUrl = URL.createObjectURL(image);
      attachmentImage.src = selectedImageUrl;
      attachmentLabel.textContent = `${chatT("medicinePhotoReady")} · ${chatT("imageProviderNotice")}`;
      attachmentPreview.hidden = false;
      notices.replaceChildren();
    });
    imageKindSelect.addEventListener("change", () => {
      if (selectedImageFile) attachmentLabel.textContent = `${chatT(imageKindSelect.value === "store" ? "storePhotoReady" : "medicinePhotoReady")} · ${chatT("imageProviderNotice")}`;
    });
    removeAttachment.addEventListener("click", clearSelectedImage);
    form.addEventListener("submit", event => { event.preventDefault(); submit(input.value, input.value, selectedImageFile); });
    input.addEventListener("keydown", event => {
      if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); form.requestSubmit(); }
    });
    window.addEventListener("nabda:languagechanged", event => {
      uiLanguage = languageOf(event.detail?.language || document.documentElement.lang);
      chatLanguageManuallySet = false;
      chatLanguage = uiLanguage;
      updateLabels();
    });
    window.addEventListener("pagehide", () => {
      stopVoice();
      for (const url of transcriptImageUrls) URL.revokeObjectURL(url);
      transcriptImageUrls.clear();
    }, { once: true });
    if (!speechRecognitionAvailable) {
      microphone.disabled = true;
      notices.append(make("p", "nabda-assistant__notice", uiT("voiceUnsupported")));
    }
    if (!speechOutputAvailable) muteButton.disabled = true;
    updateLabels();
    state("idle");
    window.NabdaAssistantWidget = { open: () => { if (panel.hidden) launcher.click(); }, close: () => { if (!panel.hidden) launcher.click(); } };
    if (new URLSearchParams(window.location.search).get("assistant") === "open") window.NabdaAssistantWidget.open();
  }

  Promise.resolve(window.NabdaI18nReady)
    .then(() => window.i18next.loadNamespaces("ai"))
    .then(() => window.i18next.loadLanguages(["en", "ar"]))
    .then(() => {
      if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
      else start();
    })
    .catch(error => console.error("Nabda assistant could not start.", error));
})();
