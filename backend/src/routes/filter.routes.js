import { Router } from "express";
import {
  getFilters,
  createFilter,
  updateFilter,
  deleteFilter,
} from "../controllers/search.controllers.js";
import { verifyJWT } from "../middlewares/auth.middleware.js";
import { validate } from "../middlewares/validator.middleware.js";
import {
  createFilterValidator,
  updateFilterValidator,
} from "../validators/index.js";

const router = Router();

router.use(verifyJWT);

router
  .route("/")
  .get(getFilters)
  .post(createFilterValidator(), validate, createFilter);

router
  .route("/:filterId")
  .put(updateFilterValidator(), validate, updateFilter)
  .delete(deleteFilter);

export default router;
