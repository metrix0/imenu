import {
  normalizeCustomerPhone,
  customerSegment,
  habitDue,
  purchaseHabits,
  purchaseHabitLabel,
  visiblePurchaseHabits,
  readAutomationSettings,
  automationDailyShares,
  loyaltyReminderText,
  DEFAULT_AUTOMATION_DAILY_LIMIT,
  legacyCheckoutAddress,
} from "./crmRules";
describe("CRM rules", () => {
  test("local and international Brazilian phones share an identity", () => {
    expect(normalizeCustomerPhone("(19) 99999-1234")).toBe("5519999991234");
    expect(normalizeCustomerPhone("+55 (19) 99999-1234")).toBe("5519999991234");
    expect(normalizeCustomerPhone("123")).toBeNull();
  });
  test("inactivity takes precedence over VIP and metrics remain time dependent", () => {
    const now = new Date("2026-10-23T20:00:00Z").getTime();
    expect(customerSegment(50, 200000, "2026-08-01T20:00:00Z", now)).toBe(
      "Inativo",
    );
    expect(customerSegment(50, 200000, "2026-09-20T20:00:00Z", now)).toBe(
      "Em risco",
    );
    expect(customerSegment(10, 90000, "2026-10-20T20:00:00Z", now)).toBe("Destaque");
    expect(customerSegment(3, 9000, "2026-10-20T20:00:00Z", now)).toBe(
      "Frequente",
    );
  });
  test("shared daily cap defaults to 15, ignores old per-type limits and protects cooldowns", () => {
    const settings = readAutomationSettings({
      dailyTotalLimit: 18,
      habit: { enabled: true, dailyLimit: 999, cooldownDays: 1 },
      reactivation: { enabled: true, days: 365, dailyLimit: 999, cooldownDays: 1 },
      cart: { enabled: true, dailyLimit: 999, cooldownDays: 0 },
    });
    expect(settings.dailyTotalLimit).toBe(18);
    expect(settings.reactivation).toMatchObject({ enabled: true, days: 30, cooldownDays: 120 });
    expect(settings.cart).toMatchObject({ enabled: true, cooldownDays: 7 });
    expect(settings.cart).not.toHaveProperty("dailyLimit");
    expect(DEFAULT_AUTOMATION_DAILY_LIMIT).toBe(15);
    expect(readAutomationSettings(null).dailyTotalLimit).toBe(15);
    expect(readAutomationSettings({ dailyTotalLimit: 10 }).dailyTotalLimit).toBe(10);
    expect(readAutomationSettings({ dailyTotalLimit: 9999 }).dailyTotalLimit).toBe(1000);
    expect(readAutomationSettings({ dailyTotalLimit: -4 }).dailyTotalLimit).toBe(1);
  });
  test("active automation weights distribute budget using largest remainders", () => {
    const settings = readAutomationSettings({
      dailyTotalLimit: 18,
      habit: { enabled: true },
      reactivation: { enabled: true },
      cart: { enabled: true },
    });
    expect(automationDailyShares(settings)).toEqual({ cart: 6, reactivation: 4, habit: 8, loyalty: 0 });
    settings.dailyTotalLimit = 9;
    expect(automationDailyShares(settings)).toEqual({ cart: 3, reactivation: 2, habit: 4, loyalty: 0 });
    settings.dailyTotalLimit = 10;
    expect(automationDailyShares(settings)).toEqual({ cart: 3, reactivation: 2, habit: 5, loyalty: 0 });
    settings.cart.enabled = false;
    settings.dailyTotalLimit = 12;
    expect(automationDailyShares(settings)).toEqual({ cart: 0, reactivation: 4, habit: 8, loyalty: 0 });
    settings.habit.enabled = false;
    expect(automationDailyShares(settings)).toEqual({ cart: 0, reactivation: 12, habit: 0, loyalty: 0 });
  });
  test("loyalty is opt-in and shares the existing daily cap", () => {
    expect(readAutomationSettings(null).loyalty).toMatchObject({ enabled: false, days: 3 });
    const enabled = readAutomationSettings({ dailyTotalLimit: 10, loyalty: { enabled: true, days: 90 }, cart: { enabled: true } });
    expect(enabled.loyalty.days).toBe(3);
    expect(automationDailyShares(enabled)).toEqual({ cart: 5, loyalty: 5, habit: 0, reactivation: 0 });
  });
  test("loyalty variable switches with the customer's state", () => {
    const now = Date.parse("2026-12-15T12:00:00Z");
    expect(loyaltyReminderText(8, 10, "2026-12-18T12:00:00Z", now)).toBe("Faltam 2 pedidos para sua recompensa. Seus selos expiram em 3 dias!");
    expect(loyaltyReminderText(9, 10, "2026-12-15T13:00:00Z", now)).toBe("Falta 1 pedido para sua recompensa. Seus selos expiram em 1 hora!");
    expect(loyaltyReminderText(10, 10, "2026-12-17T12:00:00Z", now)).toBe("Sua recompensa expira em 2 dias!");
  });
  const purchases = (...dates: string[]) => dates.map(created_at => ({ created_at }));
  test("two dates at similar times on different weekdays match time only", () => {
    const orders = purchases("2026-10-02T22:00:00Z", "2026-10-04T23:00:00Z");
    expect(purchaseHabits(orders)).toEqual([{ kind: "time", weekday: null, hour: 20, count: 2 }]);
    expect(habitDue(orders, new Date("2026-10-06T21:00:00Z"))).toMatchObject({ identity: "2026-10-06:20", habit: { kind: "time" } });
  });
  test("same product on two dates matches even at different times and weekdays", () => {
    const orders = purchases("2026-10-02T13:00:00Z", "2026-10-04T23:00:00Z").map(order => ({
      ...order, products: [{ id: "a", name: "Açaí" }],
    }));
    expect(purchaseHabits(orders)).toEqual([{ kind: "product", weekday: null, hour: 20, count: 2, product: "Açaí" }]);
    expect(habitDue(orders, new Date("2026-10-06T21:00:00Z"))?.habit.kind).toBe("product");
  });
  test("same weekday within twelve hours matches independently", () => {
    const orders = purchases("2026-10-02T13:00:00Z", "2026-10-09T23:00:00Z");
    expect(purchaseHabits(orders)).toEqual([{ kind: "weekday12", weekday: "Fri", hour: 15, count: 2 }]);
    expect(habitDue(orders, new Date("2026-10-16T16:00:00Z"))?.habit.kind).toBe("weekday12");
    expect(habitDue(orders, new Date("2026-10-17T16:00:00Z"))).toBeNull();
  });
  test("overlapping patterns display in priority order and send only once", () => {
    const orders = purchases("2026-10-02T19:00:00Z", "2026-10-09T23:00:00Z").map(order => ({
      ...order, products: [{ id: "a", name: "Açaí" }],
    }));
    expect(purchaseHabits(orders).map(h => h.kind)).toEqual(["time", "product", "weekday12", "weekday4"]);
    expect(habitDue(orders, new Date("2026-10-16T19:00:00Z"))?.habit.kind).toBe("time");
  });
  test("natural labels use rounded window midpoint and hide identical weekday labels", () => {
    const orders = purchases("2026-10-06T22:00:00Z", "2026-10-13T00:00:00-03:00");
    const habits = purchaseHabits(purchases("2026-10-06T22:00:00Z", "2026-10-14T00:00:00Z"));
    expect(habits[0].hour).toBe(20);
    const weekly = purchaseHabits(purchases("2026-10-06T22:00:00Z", "2026-10-14T00:00:00Z"));
    expect(visiblePurchaseHabits(weekly).map(purchaseHabitLabel)).toEqual(["Pede às 20h", "Pede Terça às 20h"]);
    expect(purchaseHabitLabel({kind:"product",weekday:null,hour:20,count:2,product:" Açaí "})).toBe("Pede Açaí");
    expect(purchaseHabits(orders).length).toBe(0);
  });
  test("distinct dates and exact four-hour boundary are enforced in Brazil", () => {
    expect(purchaseHabits(purchases("2026-10-02T19:00:00Z", "2026-10-02T22:00:00Z"))).toEqual([]);
    const orders = purchases("2026-10-03T03:00:00Z", "2026-10-10T03:00:00Z");
    expect(habitDue(orders, new Date("2026-10-24T01:00:00Z"))?.identity).toBe("2026-10-24:00");
    expect(purchaseHabits(purchases("2026-10-02T19:00:00Z", "2026-10-09T23:00:01Z")).map(h => h.kind)).toEqual(["weekday12"]);
  });
});

test("historical order addresses can fill checkout without extra stored copies", () => {
  expect(
    legacyCheckoutAddress("Rua das Flores, 123 - Centro - 12345-678 (Apto 2)"),
  ).toMatchObject({
    rua: "Rua das Flores",
    numero: "123",
    bairro: "Centro",
    cep: "12345678",
    complemento: "Apto 2",
  });
  expect(legacyCheckoutAddress("unrecognized format")).toBeNull();
});
