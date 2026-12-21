// تایپ‌های مشترک به‌صورت JSDoc؛ با `npm run typecheck` بررسی می‌شوند.
export {};

/**
 * @typedef {Object} Review
 * @property {string} id
 * @property {string} author
 * @property {number} rating
 * @property {string} date
 * @property {string} text
 */

/**
 * @typedef {Object} Product
 * @property {string} id
 * @property {string} name
 * @property {string} category
 * @property {number} price
 * @property {number} stock
 * @property {string} [description]
 * @property {Record<string, string>} [specs]
 * @property {Review[]} [reviews]
 * @property {number} [review_count]
 * @property {number} average_rating
 */

/**
 * @typedef {Object} StoreData
 * @property {Product[]} products
 */

/**
 * @typedef {Object} ShippingInfo
 * @property {number | null} default_fee_toman
 * @property {number | null} free_shipping_minimum_toman
 * @property {string | null} delivery_days
 * @property {Record<string, number>} [city_fees]
 * @property {string} [note]
 */

/**
 * @typedef {Object} StoreInfo
 * @property {ShippingInfo} shipping
 */

/**
 * @typedef {Object} ChatMessage
 * @property {"user" | "assistant"} role
 * @property {string} content
 */

/**
 * @typedef {Object} ToolCall
 * @property {string} [id]
 * @property {{ name?: string, arguments?: any }} [function]
 */

/**
 * @typedef {Object} ToolSchema
 * @property {"function"} type
 * @property {{ name: string, description: string, parameters: Record<string, any> }} function
 */

/**
 * @typedef {Object} SemanticPoint
 * @property {string} id
 * @property {string} name
 * @property {number} x
 * @property {number} y
 * @property {number | null} z
 * @property {string | null} category
 * @property {number} sim
 * @property {number} lexical
 * @property {number} score
 * @property {number | null} price
 * @property {number | null} stock
 */

/**
 * @typedef {Object} SemanticMap
 * @property {string} query
 * @property {string} [correctedQuery]
 * @property {number} threshold
 * @property {number} strongThreshold
 * @property {number} lexicalBoost
 * @property {number} topK
 * @property {number} dim
 * @property {number} dims
 * @property {number} varianceExplained
 * @property {number} varianceExplained2d
 * @property {{ x: number, y: number, z: number | null }} queryPoint
 * @property {string[]} matchIds
 * @property {SemanticPoint[]} points
 */

/**
 * @typedef {Object} OrderForm
 * @property {"order_details"} type
 * @property {string} orderRef
 * @property {Record<string, string>} [values]
 * @property {string} [error]
 */

/**
 * @typedef {Object} ToolResult
 * @property {string} text
 * @property {SemanticMap} [map]
 * @property {OrderForm} [form]
 */

/**
 * @typedef {Object} ToolContext
 * @property {AbortSignal} [signal]
 * @property {string} [lastUserText]
 * @property {string | null} [user]
 */

/**
 * @typedef {(args: Record<string, any>, ctx?: ToolContext) => Promise<string | ToolResult> | string | ToolResult} ToolImplementation
 */

/**
 * @typedef {Object} ChatEvent
 * @property {"thinking" | "content" | "tool" | "map" | "stats" | "error"} type
 * @property {string} [delta]
 * @property {string} [id]
 * @property {string} [name]
 * @property {any} [args]
 * @property {"running" | "done" | "error"} [status]
 * @property {string} [result]
 * @property {number} [ms]
 * @property {SemanticMap} [map]
 * @property {OrderForm} [form]
 * @property {number} [tokens]
 * @property {number} [durationMs]
 * @property {number} [tokensPerSecond]
 * @property {string} [message]
 */

/**
 * @typedef {Object} StreamAssistantOptions
 * @property {(event: ChatEvent) => void} emit
 * @property {ChatMessage[]} messages
 * @property {string} model
 * @property {boolean} think
 * @property {AbortSignal} signal
 * @property {string} [lastUserText]
 * @property {string | null} [user]
 */

/**
 * @typedef {Object} OrderAddress
 * @property {string} province
 * @property {string} city
 * @property {string} street
 * @property {string | null} [alley]
 * @property {string} plaque
 * @property {string | null} [unit]
 * @property {string} postalCode
 */

/**
 * @typedef {Object} PendingOrder
 * @property {string} code
 * @property {string | null} confirmationCode
 * @property {string} user
 * @property {string} productId
 * @property {string} productName
 * @property {number} unitPrice
 * @property {number} quantity
 * @property {number} subtotal
 * @property {number} total
 * @property {number} discountAmount
 * @property {string | null} discountCode
 * @property {OrderAddress | null} address
 * @property {number} createdAt
 * @property {number} [updatedAt]
 * @property {"draft" | "pending" | "confirmed"} status
 * @property {number} [confirmedAt]
 */

/**
 * @typedef {Object} DiscountRule
 * @property {"percent" | "fixed"} type
 * @property {number} value
 * @property {number} [max_discount_toman]
 * @property {number} [min_order_toman]
 * @property {boolean} [active]
 */

/**
 * @typedef {Object} DiscountData
 * @property {Record<string, DiscountRule>} codes
 */

/**
 * @typedef {Object} EmbeddingIndexProduct
 * @property {string} id
 * @property {string} name
 * @property {number[]} vector
 * @property {number} x
 * @property {number} y
 * @property {number} [z]
 * @property {number} [norm]
 */

/**
 * @typedef {Object} EmbeddingIndex
 * @property {number} dim
 * @property {number[]} mean
 * @property {number[][]} components
 * @property {number} [varianceExplained]
 * @property {number} [varianceExplained2d]
 * @property {EmbeddingIndexProduct[]} products
 */
