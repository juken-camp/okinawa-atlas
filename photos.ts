import credits from "./photos.json" with {type:"json"};
import { safe } from "./catalog.ts";

const photos = new Map(credits.map((photo) => [photo.school, photo]));

export function photoCover(name: string) {
  const photo = photos.get(name);
  if (!photo) return "";
  return `<img class="schoolPhoto" draggable="false" src="./schools/${photo.file}" alt="${safe(name)}高校の写真"><button type="button" class="viewPhoto" aria-haspopup="dialog"><svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M3 6h4l2-3h6l2 3h4v14H3z"/><circle cx="12" cy="13" r="4"/></svg>写真・出典</button>`;
}

export function bindPhoto(cover: HTMLElement, name: string, fallback: string) {
  const photo = photos.get(name)!;
  const image = cover.querySelector("img")!;
  const view = cover.querySelector("button")!;
  const fail = () => {
    cover.classList.remove("photographed");
    image.remove();
    view.remove();
    cover.insertAdjacentHTML("beforeend", fallback);
  };
  image.onerror = fail;
  if (image.complete && !image.naturalWidth) {
    fail();
    return;
  }
  view.onclick = () => {
    const viewer = document.createElement("dialog");
    viewer.className = "photoViewer";
    viewer.setAttribute("aria-labelledby", "photoTitle");
    const license = photo.licenseUrl
      ? `<a href="${safe(photo.licenseUrl)}" target="_blank" rel="noopener">${safe(photo.license)}</a>`
      : safe(photo.license);
    const source = photo.direct
      ? ""
      : '　<a href="https://okinawa-koukou.jp/" target="_blank" rel="noopener">学校別データブック ↗</a>';
    viewer.innerHTML = `<form method="dialog"><button autofocus aria-label="写真を閉じる">×</button></form>
   <div class="byline"><h2 id="photoTitle">${safe(name)}高校</h2>
   <p>撮影　${safe(photo.author)}　·　${license}</p>
   <p><a href="${safe(photo.pageUrl)}" target="_blank" rel="noopener">Wikimedia Commons 原典 ↗</a>${source}</p>
   <small>${photo.direct ? "掲載用に縮小した写真です。" : "掲載用にトリミング・縮小した写真です。"}現在の外観と異なる場合があります。</small></div>`;
    viewer.prepend(image.cloneNode(true));
    viewer.onclose = () => viewer.remove();
    viewer.onclick = (e) => {
      if (e.target === viewer) viewer.close();
    };
    document.body.append(viewer);
    viewer.showModal();
  };
}
