const STORAGE_KEY = "kbju-calculator-last-result";

const goalSettings = {
  cut_slow: { calorieMultiplier: 0.85, proteinPerKg: 1.8, title: "мягкое похудение" },
  cut_fast: { calorieMultiplier: 0.75, proteinPerKg: 2.0, title: "быстрое похудение" },
  maintain: { calorieMultiplier: 1.0, proteinPerKg: 1.6, title: "поддержание веса" },
  gain: { calorieMultiplier: 1.1, proteinPerKg: 1.8, title: "набор массы" },
};

const form = document.querySelector("#calculatorForm");
const resultPlaceholder = document.querySelector("#resultPlaceholder");
const resultContent = document.querySelector("#resultContent");
const resetButton = document.querySelector("#resetButton");

function toNumber(value) {
  return Number(String(value).replace(",", "."));
}

function validateNumberField(input, min, max, label) {
  const value = toNumber(input.value);
  const errorElement = document.querySelector(`[data-error-for="${input.id}"]`);

  if (!Number.isFinite(value) || value < min || value > max) {
    input.classList.add("invalid");
    errorElement.textContent = `${label}: введите число от ${min} до ${max}`;
    return null;
  }

  input.classList.remove("invalid");
  errorElement.textContent = "";
  return value;
}

function collectAndValidateData() {
  const age = validateNumberField(form.age, 14, 90, "Возраст");
  const height = validateNumberField(form.height, 120, 230, "Рост");
  const weight = validateNumberField(form.weight, 35, 250, "Вес");

  if (age === null || height === null || weight === null) {
    return null;
  }

  return {
    gender: form.gender.value,
    age,
    height,
    weight,
    activity: toNumber(form.activity.value),
    goal: form.goal.value,
  };
}

function calculateBmr({ gender, weight, height, age }) {
  // Формула Миффлина — Сан Жеора.
  const base = 10 * weight + 6.25 * height - 5 * age;
  return gender === "male" ? base + 5 : base - 161;
}

function getBmiCategory(bmi) {
  if (bmi < 18.5) return "ниже нормы";
  if (bmi < 25) return "норма";
  if (bmi < 30) return "избыточный вес";
  return "ожирение";
}

function calculateNutrition(data) {
  const settings = goalSettings[data.goal];
  const bmr = calculateBmr(data);
  const maintenanceCalories = bmr * data.activity;
  const targetCalories = maintenanceCalories * settings.calorieMultiplier;

  const protein = data.weight * settings.proteinPerKg;
  const fat = data.weight * 0.8;
  const caloriesFromProteinAndFat = protein * 4 + fat * 9;
  const carbs = Math.max((targetCalories - caloriesFromProteinAndFat) / 4, 0);
  const bmi = data.weight / ((data.height / 100) ** 2);
  const waterMin = data.weight * 30 / 1000;
  const waterMax = data.weight * 35 / 1000;

  return {
    bmr: Math.round(bmr),
    maintenanceCalories: Math.round(maintenanceCalories),
    targetCalories: Math.round(targetCalories),
    protein: Math.round(protein),
    fat: Math.round(fat),
    carbs: Math.round(carbs),
    bmi: bmi.toFixed(1),
    bmiCategory: getBmiCategory(bmi),
    waterMin: waterMin.toFixed(1),
    waterMax: waterMax.toFixed(1),
    goalTitle: settings.title,
  };
}

function renderResult(result) {
  resultPlaceholder.classList.add("hidden");
  resultContent.classList.remove("hidden");

  resultContent.innerHTML = `
    <div class="metric-grid">
      <div class="metric">
        <span class="metric__label">Целевые калории</span>
        <span class="metric__value">${result.targetCalories} ккал</span>
      </div>
      <div class="metric">
        <span class="metric__label">Поддержание</span>
        <span class="metric__value">${result.maintenanceCalories} ккал</span>
      </div>
      <div class="metric">
        <span class="metric__label">Белки</span>
        <span class="metric__value">${result.protein} г</span>
      </div>
      <div class="metric">
        <span class="metric__label">Жиры / углеводы</span>
        <span class="metric__value">${result.fat} г / ${result.carbs} г</span>
      </div>
    </div>
    <div class="recommendation">
      <strong>Итог:</strong> режим — ${result.goalTitle}. Базовый обмен: ${result.bmr} ккал.
      ИМТ: ${result.bmi} (${result.bmiCategory}). Ориентир по воде: ${result.waterMin}–${result.waterMax} л/день.
      Это не медицинская рекомендация, а учебный расчёт для планирования питания.
    </div>
  `;
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const data = collectAndValidateData();

  if (!data) {
    resultPlaceholder.textContent = "Проверь поля с ошибками и повтори расчёт.";
    resultPlaceholder.classList.remove("hidden");
    resultContent.classList.add("hidden");
    return;
  }

  const result = calculateNutrition(data);
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ data, result }));
  renderResult(result);
});

resetButton.addEventListener("click", () => {
  form.reset();
  localStorage.removeItem(STORAGE_KEY);
  resultContent.classList.add("hidden");
  resultPlaceholder.classList.remove("hidden");
  resultPlaceholder.textContent = "Заполни форму и нажми «Рассчитать».";
});

function restoreLastResult() {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (!saved) return;

  try {
    const parsed = JSON.parse(saved);
    Object.entries(parsed.data).forEach(([key, value]) => {
      if (form[key]) form[key].value = value;
    });
    renderResult(parsed.result);
  } catch {
    localStorage.removeItem(STORAGE_KEY);
  }
}

restoreLastResult();
