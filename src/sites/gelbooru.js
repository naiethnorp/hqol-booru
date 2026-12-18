// gelbooru.com: Gelbooru 0.2.5. The DAPI needs api_key + user_id (401 without);
// without a key, lists come from the HTML and each post's details from its page.
import { gelbooruSite } from "./gelbase.js";

export default gelbooruSite({
  id: "gelbooru",
  name: "Gelbooru",
  hosts: ["gelbooru.com"],
  connect: ["gelbooru.com", "img2.gelbooru.com", "img3.gelbooru.com", "img4.gelbooru.com", "video-cdn1.gelbooru.com", "video-cdn2.gelbooru.com", "video-cdn3.gelbooru.com", "video-cdn4.gelbooru.com"],
  dapi: "key",
  apiKeyHelp: "https://gelbooru.com/index.php?page=account&s=options",
});
