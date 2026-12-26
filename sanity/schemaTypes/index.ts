import { homeSchema } from './home'
import { aboutSchema } from './about'

import { projectsSchema } from './projects'
import { projectVideoSchema } from './projectVideo'
import { projectHighlightImageSchema } from './projectHighlightImage'
import { blogSchema } from './blog'
import { gallerySchema } from './gallery'
import { projectCategorySchema } from './projectCategory'
import { reviewsSchema } from './reviews'

export const schemaTypes = [
  projectVideoSchema,
  projectHighlightImageSchema,
  projectCategorySchema,
  homeSchema,
  aboutSchema,

  projectsSchema,
  blogSchema,
  gallerySchema,
  reviewsSchema,
]
