// Runs before the app and its styles load. Preview links leave the saved preference alone.
{
  let theme = new URLSearchParams(location.search).get("theme");
  if (theme !== "light" && theme !== "dark") {
    try {
      theme = localStorage.getItem("starship.theme");
    } catch {
      // Private browsing can block storage.
    }
  }
  const root = document.documentElement;
  root.dataset.theme = theme === "light" ? "light" : "dark";
  document.querySelector('meta[name="theme-color"]').content = getComputedStyle(root).getPropertyValue("--page").trim();
}
