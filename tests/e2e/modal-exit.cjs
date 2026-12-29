const assert = require("node:assert/strict");
const os = require("node:os");
const path = require("node:path");

async function verifyModalExit(page, base) {
    await page.goto(base + "/painel/mesas", { waitUntil: "domcontentloaded" });
    const openButton = page.getByRole("button", { name: "Adicionar mesa", exact: true }).first();
    const dialog = page.locator('[role="dialog"]').filter({
        hasText: "Adicionar mesa",
    });
    const style = await page.addStyleTag({ content: `
        [role="dialog"][inert] { transition-duration: 1s !important; }
        button[aria-label="Fechar modal pelo fundo"][tabindex="-1"] { transition-duration: 1.2s !important; }
    ` });

    try {
        await openButton.waitFor();
        const initialOverflow = await page.evaluate(() => document.body.style.overflow);
        await openButton.click();
        await dialog.waitFor();
        await dialog.evaluate(element => Promise.allSettled(element.getAnimations().map(animation => animation.finished)));
        await dialog.getByRole("button", { name: "Cancelar", exact: true }).click();
        // Hold both layers halfway through exit, past the old 200 ms deadline.
        const exit = await dialog.evaluateHandle(element => {
            const backdrop = element.previousElementSibling;
            const pauseAtMidpoint = layer => {
                const transitions = layer.getAnimations().filter(animation => "transitionProperty" in animation);
                for (const transition of transitions) {
                    transition.pause();
                    transition.currentTime = transition.effect.getComputedTiming().endTime / 2;
                }
                return transitions;
            };
            return {
                element, backdrop,
                dialogTransitions: pauseAtMidpoint(element),
                backdropTransitions: pauseAtMidpoint(backdrop),
            };
        });
        try {
            const halfway = await exit.evaluate(async state => {
                await new Promise(resolve => setTimeout(resolve, 300));
                return {
                    attached: state.element.isConnected,
                    visible: [state.element, state.backdrop].every(layer => {
                        const opacity = Number(getComputedStyle(layer).opacity);
                        return opacity > 0 && opacity < 1;
                    }),
                    scrollLocked: document.body.style.overflow === "hidden",
                    animated: state.dialogTransitions.length > 0 && state.backdropTransitions.length > 0,
                };
            });
            assert.deepEqual(halfway, { attached: true, visible: true, scrollLocked: true, animated: true },
                "Dialog and backdrop should stay visible and keep scroll locked until exit finishes");

            const backdropStillExiting = await exit.evaluate(async state => {
                for (const transition of state.dialogTransitions) transition.finish();
                await new Promise(resolve => requestAnimationFrame(resolve));
                return state.backdropTransitions.some(transition => transition.playState === "paused");
            });
            assert.ok(backdropStillExiting);
            assert.equal(await dialog.count(), 1, "Finishing the dialog should leave its backdrop attached");

            await exit.evaluate(state => {
                for (const transition of state.backdropTransitions) transition.finish();
            });
            await dialog.waitFor({ state: "detached" });
            assert.equal(await page.evaluate(() => document.body.style.overflow), initialOverflow);
        } finally {
            await exit.dispose();
        }
    } finally {
        await style.evaluate(element => element.remove());
    }
}

async function runLocal(candidate) {
    const sessionPath = process.env.IMENU_QA_SESSION || path.join(os.homedir(), "AI-Apps", "iMenu-QA", "session.cjs");
    const { withQA } = require(sessionPath);
    await withQA(async ({ page, base }) => {
        await verifyModalExit(page, base);
        console.log("PASS shared modal exit");
    }, { candidate });
}

module.exports = { verifyModalExit };
if (require.main === module) runLocal(process.argv[2]).catch(error => {
    console.error("Shared modal exit regression:", error.message);
    process.exitCode = 1;
});
