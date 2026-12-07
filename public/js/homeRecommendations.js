"use strict";
(() => {
  const grid = document.getElementById("recommendationList");
  const status = document.getElementById("recommendationStatus");
  if (!grid || !status) return;
  let version = 0;
  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = String(text);
    return element;
  }
  function card(movie, index) {
    const link = node("a", "mr-trending-card");
    link.href = `/movie.html?id=${encodeURIComponent(movie.movie_id)}`;
    const poster = node("div", "mr-trending-poster");
    const placeholder = node(
      "div",
      "mr-poster-placeholder",
      "No poster available",
    );
    poster.append(placeholder);
    if (
      typeof movie.poster_path === "string" &&
      /^https?:\/\//i.test(movie.poster_path)
    ) {
      const image = node("img");
      image.alt = `${movie.title} poster`;
      image.loading = "lazy";
      image.decoding = "async";
      image.onload = () => {
        placeholder.hidden = true;
      };
      image.onerror = () => {
        image.remove();
        placeholder.hidden = false;
      };
      image.src = movie.poster_path;
      poster.append(image);
    }
    poster.append(
      node("span", "mr-trend-position", String(index + 1).padStart(2, "0")),
    );
    const details = node("div", "mr-trend-details");
    details.append(
      node("h3", "mr-trend-title", movie.title || "Untitled movie"),
      node("p", "mr-trend-year", movie.release_year || "Unknown year"),
      node("p", "mr-recommendation-reason", movie.reason),
      node("span", "mr-rate-button", "View movie"),
    );
    link.append(poster, details);
    return link;
  }
  async function load() {
    const requestVersion = ++version;
    grid.replaceChildren();
    status.textContent = "Finding movies for you…";
    try {
      const response = await fetch("/api/recommendations", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ includeReviews: false }),
      });
      const data = await response.json();
      if (requestVersion !== version) return;
      if (!response.ok)
        throw new Error(data.error || "Unable to load recommendations.");
      if (!Array.isArray(data.recommendations))
        throw new Error("Unexpected recommendation response.");
      data.recommendations
        .slice(0, 5)
        .forEach((movie, index) => grid.append(card(movie, index)));
      status.textContent =
        data.message ||
        (data.recommendations.length
          ? ""
          : "Rate movies to get recommendations.");
    } catch (error) {
      if (requestVersion === version)
        status.textContent = error.message || "Unable to load recommendations.";
    }
  }
  async function init() {
    try {
      const response = await fetch("/api/me", { cache: "no-store" });
      if (response.status === 401) {
        status.replaceChildren(node("a", "", "Log in"));
        status.firstChild.href = "/login.html";
        status.append(" to see personalized movie recommendations.");
        return;
      }
      if (!response.ok) throw new Error("Unable to check your account.");
      const { user } = await response.json();
      if (!user?.user_id) throw new Error("Unable to identify your account.");
      await load();
    } catch (error) {
      status.textContent = error.message || "Unable to load recommendations.";
    }
  }
  init();
})();
