
const params = new URLSearchParams(window.location.search);
const t = key => window.NabdaI18n?.t(key, { ns: "appointments" }) || key;
let savedSelection = {};
try { savedSelection = JSON.parse(sessionStorage.getItem("nabda:selectedAppointmentDoctor") || "{}"); } catch { savedSelection = {}; }
const normalizeSearch = value => String(value || "").normalize("NFKC").toLowerCase().trim().replace(/[أإآٱ]/g,"ا").replace(/ة/g,"ه").replace(/ى/g,"ي").replace(/[\u064B-\u065F\u0670ـ]/g,"").replace(/\s+/g," ");
const localizedValue = (value, values) => {
    if (values === specialtyKeys && window.NabdaI18n?.medicalSpecialty) return window.NabdaI18n.medicalSpecialty(value);
    const key = normalizeSearch(value);
    const arabicAliases = { "عمان":"amman", "الزرقاء":"zarqa", "اربد":"irbid", "العقبه":"aqaba", "السلط":"salt", "طب عام":"generalMedicine", "الطب العام":"generalMedicine", "طب الاسره":"generalMedicine", "طب القلب":"cardiology", "امراض القلب":"cardiology", "القلب":"cardiology", "طب الاسنان":"dentistry", "الاسنان":"dentistry", "طب الاطفال":"pediatrics", "الاطفال":"pediatrics", "طب العظام":"orthopedics", "جراحه العظام":"orthopedics", "العظام":"orthopedics", "امراض النساء":"gynecology", "النسائيه":"gynecology", "الامراض الجلديه":"dermatology", "الجلديه":"dermatology" };
    const translatedKey = values[key] || arabicAliases[key];
    return translatedKey ? t(translatedKey) : value;
};
const specialtyKeys = { "general medicine": "generalMedicine", "general practitioner": "generalMedicine", cardiology: "cardiology", dentistry: "dentistry", pediatrics: "pediatrics", orthopedics: "orthopedics", gynecology: "gynecology", dermatology: "dermatology" };
const areaKeys = { amman: "amman", zarqa: "zarqa", irbid: "irbid", aqaba: "aqaba", salt: "salt" };

const area = params.get("area") || savedSelection.area || "";
const requestedDoctor = params.get("doctor") || savedSelection.doctor || "";
const requestedDoctorId = params.get("doctorId") || savedSelection.doctorId || "";
const resolvedDoctor = window.CarePlusClinic?.resolveDoctor(requestedDoctor, requestedDoctorId)
    || window.CarePlusClinic?.resolveDoctor(requestedDoctor);
const doctorId = resolvedDoctor?.doctorId || requestedDoctorId;
const doctor = resolvedDoctor?.profile?.name || requestedDoctor;
const specialty = resolvedDoctor?.profile?.specialty || params.get("specialty") || savedSelection.specialty || "";
const image = resolvedDoctor?.profile?.photo || params.get("image") || savedSelection.image || "";
const doctorNameElement = document.getElementById("doctorName");
const doctorSpecialtyElement = document.getElementById("doctorSpecialty");
const doctorAreaElement = document.getElementById("doctorArea");
function setDynamicText(element, value) {
    element.textContent = value;
    // The shared i18n mutation observer must not replace selected booking data
    // with the static placeholder translation after this script renders it.
    element.dataset.i18nDynamic = "true";
}

// عرض معلومات الدكتور المختار من صفحة Book
setDynamicText(doctorNameElement, doctor || t("doctorNotSelected"));

setDynamicText(doctorSpecialtyElement,
    specialty ? localizedValue(specialty, specialtyKeys) : t("specialtyNotSelected"));

setDynamicText(doctorAreaElement,
    area ? localizedValue(area, areaKeys) : t("areaNotSelected"));

// صورة الدكتور
const doctorImage = document.getElementById("doctorImage");

if (image) {
    doctorImage.src = image;
} else {
    doctorImage.src =
        "https://placehold.co/200x200/e1f3f3/168f9b?text=Doctor";
}

doctorImage.onerror = function () {
    this.onerror = null;
    this.src =
        "https://placehold.co/200x200/e1f3f3/168f9b?text=Doctor";
};

// تحديد تاريخ اليوم ومنع اختيار تاريخ سابق
const dateInput = document.getElementById("appointmentDate");

function getToday() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
}

const today = getToday();

dateInput.min = today;
dateInput.value = today;

// اختيار الوقت
let selectedTime = "";
let renderedDate = "";

const errorMessage = document.getElementById("errorMessage");
const continueButton = document.getElementById("continueButton");
function syncContinueButton() {
    continueButton.disabled = !(area && specialty && doctor && dateInput.value && selectedTime);
}

function renderAvailableSlots() {
    const schedule = window.CarePlusClinic?.getSchedule(doctorId);
    const grid = document.getElementById("timeGrid");
    if (!doctor) {
        grid.innerHTML = `<p class="time-hint">${t("doctorNotSelected")}</p>`;
        syncContinueButton();
        return;
    }
    if (!schedule) {
        grid.innerHTML = `<p class="time-hint">${t("noAvailableTimes")}</p>`;
        syncContinueButton();
        return;
    }
    const date = dateInput.value;
    const day = new Date(`${date}T12:00:00`).getDay();
    const dayHours = schedule.dayHours?.[day];
    const start = dayHours?.start || schedule.start || "09:00";
    const end = dayHours?.end || schedule.end || "17:00";
    const duration = Math.max(15, Number(schedule.duration) || 30);
    const unavailable = (schedule.holidays || []).some(item => item.date === date);
    const slots = [];
    if (!unavailable && (schedule.days || [0,1,2,3,4,5,6]).includes(day) && start < end) {
        let cursor = Number(start.slice(0, 2)) * 60 + Number(start.slice(3, 5));
        const finish = Number(end.slice(0, 2)) * 60 + Number(end.slice(3, 5));
        const breakStart = schedule.breakStart ? Number(schedule.breakStart.slice(0,2))*60 + Number(schedule.breakStart.slice(3,5)) : -1;
        const breakEnd = schedule.breakEnd ? Number(schedule.breakEnd.slice(0,2))*60 + Number(schedule.breakEnd.slice(3,5)) : -1;
        while (cursor + duration <= finish) {
            const slot = `${String(Math.floor(cursor / 60)).padStart(2, "0")}:${String(cursor % 60).padStart(2, "0")}`;
            const hasValidBreak = breakStart >= 0 && breakEnd > breakStart;
            const duringBreak = hasValidBreak && cursor < breakEnd && cursor + duration > breakStart;
        const labelHour = Math.floor(cursor / 60) % 12 || 12;
            const labelSuffix = Math.floor(cursor / 60) >= 12 ? "PM" : "AM";
            const slotLabel = `${String(labelHour).padStart(2, "0")}:${String(cursor % 60).padStart(2, "0")} ${labelSuffix}`;
            if (!duringBreak && window.CarePlusClinic.isAvailable({ doctor, doctorId, date, time: slotLabel })) slots.push(slot);
            cursor += duration;
        }
    }
    let previousSlot = "";
    if (date === renderedDate && selectedTime) {
        const match = selectedTime.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
        if (match) {
            let hour = Number(match[1]) % 12;
            if (match[3].toUpperCase() === "PM") hour += 12;
            previousSlot = `${String(hour).padStart(2, "0")}:${match[2]}`;
        }
    }
    const previousSelection = selectedTime;
    selectedTime = previousSlot && slots.includes(previousSlot) ? previousSelection : "";
    renderedDate = date;
    grid.innerHTML = slots.length ? slots.map(slot => {
        const [hour, minute] = slot.split(":").map(Number);
        const labelHour = hour % 12 || 12;
        const suffix = hour >= 12 ? "PM" : "AM";
        const value = `${String(labelHour).padStart(2, "0")}:${String(minute).padStart(2, "0")} ${suffix}`;
        const locale = window.i18next?.language?.startsWith("ar") ? "ar-JO-u-nu-latn" : "en-JO";
        const label = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hour12: true, timeZone: "UTC" }).format(new Date(Date.UTC(2000, 0, 1, hour, minute)));
        return `<button type="button" class="time-slot ${value === selectedTime ? "selected" : ""}" data-time-value="${value}">${label}</button>`;
    }).join("") : `<p class="time-hint" data-i18n="noAvailableTimes">${t("noAvailableTimes")}</p>`;
    grid.querySelectorAll(".time-slot").forEach(button => button.addEventListener("click", function () {
        grid.querySelectorAll(".time-slot").forEach(slot => slot.classList.remove("selected"));
        this.classList.add("selected");
        selectedTime = this.dataset.timeValue;
        errorMessage.textContent = "";
        errorMessage.style.display = "none";
        syncContinueButton();
    }));
    syncContinueButton();
}

dateInput.addEventListener("change", renderAvailableSlots);
window.CarePlusClinic?.subscribe(renderAvailableSlots);
window.addEventListener("nabda:languagechanged", () => {
    setDynamicText(doctorNameElement, doctor || t("doctorNotSelected"));
    setDynamicText(doctorSpecialtyElement, specialty ? localizedValue(specialty, specialtyKeys) : t("specialtyNotSelected"));
    setDynamicText(doctorAreaElement, area ? localizedValue(area, areaKeys) : t("areaNotSelected"));
    renderAvailableSlots();
});
// إظهار رسالة الخطأ
function showError(message) {
    errorMessage.textContent = message;
    errorMessage.style.display = "block";
}

// الانتقال إلى صفحة Review
continueButton.addEventListener("click", function (event) {
    event.preventDefault();

    errorMessage.textContent = "";
    errorMessage.style.display = "none";

    // التأكد من وجود معلومات الدكتور
    if (!area || !specialty || !doctor) {
        showError(t("returnSelectDoctor"));
        return;
    }

    // التأكد من اختيار التاريخ
    if (!dateInput.value) {
        showError(t("selectAppointmentDate"));
        dateInput.focus();
        return;
    }

    // منع التاريخ السابق لليوم
    if (dateInput.value < getToday()) {
        showError(t("selectFutureDate"));
        dateInput.focus();
        return;
    }

    // التأكد من اختيار الوقت
    if (!selectedTime) {
        showError(t("selectAvailableSlot"));
        return;
    }

    // إرسال جميع المعلومات إلى Review
    const reviewParams = new URLSearchParams({
        area: area,
        specialty: specialty,
        doctor: doctor,
        doctorId: doctorId,
        date: dateInput.value,
        time: selectedTime
    });

    if (image) {
        reviewParams.set("image", image);
    }

    // Review فولدر منفصل داخل Book
    window.location.href =
        "/Patient/Appointments/Review?" + reviewParams.toString();
});

// Register navigation validation before rendering the schedule, so a render
// failure can never leave a live link to an empty review page.
try { renderAvailableSlots(); }
catch (error) {
    console.error("Could not render appointment availability.", error);
    document.getElementById("timeGrid").innerHTML = `<p class="time-hint">${t("noAvailableTimes")}</p>`;
    syncContinueButton();
}
