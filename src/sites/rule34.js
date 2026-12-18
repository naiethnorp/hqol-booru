// rule34.xxx: Gelbooru 0.2. The DAPI needs api_key + user_id ("Missing
// authentication"); without a key, lists come from the HTML and each post's
// details from its page.
import { gelbooruSite } from "./gelbase.js";

export default gelbooruSite({
  id: "rule34",
  name: "Rule 34",
  hosts: ["rule34.xxx"],
  connect: ["rule34.xxx", "api.rule34.xxx", "wimg.rule34.xxx"],
  dapi: "key",
  apiKeyHelp: "https://rule34.xxx/index.php?page=account&s=options",
});
