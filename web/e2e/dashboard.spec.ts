import { expect, test } from "@playwright/test";

test("loads the dashboard, creates a job, and sees it in the jobs table", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { name: /Worker & job control room/i })).toBeVisible();
  await expect(page.getByTestId("jobs-table")).toBeVisible();
  await expect(page.getByTestId("stat-doubles")).toContainText("0");

  // Wait for the initial dashboard queries to settle so the map/stats are live.
  await expect(page.getByText(/workers plotted/)).toBeVisible();

  await page.getByTestId("lon-input").fill("-122.4");
  await page.getByTestId("lat-input").fill("37.76");
  await page.getByTestId("create-job-button").click();

  const result = page.getByTestId("create-job-result");
  await expect(result).toBeVisible();
  const text = await result.innerText();
  const match = text.match(/Job #(\d+)/);
  expect(match, `unexpected create-job result: ${text}`).not.toBeNull();
  const jobId = match![1];

  const row = page.getByTestId(`job-row-${jobId}`);
  await expect(row).toBeVisible();
  await expect(row).toContainText(`#${jobId}`);
  await expect(row).toContainText(/assigned|queued/i);

  // Interactive stats refresh reflects the new job.
  await expect(page.getByTestId("stat-doubles")).toContainText("0");
});
