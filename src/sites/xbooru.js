// xbooru.com: Gelbooru 0.2, DAPI open without a key.
import { gelbooruSite } from "./gelbase.js";

export default gelbooruSite({
  id: "xbooru",
  name: "Xbooru",
  hosts: ["xbooru.com"],
  connect: ["xbooru.com", "img.xbooru.com"],
  dapi: "open",
});
