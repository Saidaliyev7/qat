import React, { memo } from 'react'
import styled from 'styled-components'

const Box = styled.aside`
  padding: 16px;
  border: 1px solid #ddd;
  background: ${(p) => (p.highlight ? '#fffbe6' : 'white')};
`

const Row = styled.p`
  display: flex;
  justify-content: space-between;
  font-weight: ${({ strong }) => (strong ? 700 : 400)};
`

function Summary({ items, total, highlight }) {
  return (
    <Box highlight={highlight}>
      {items.length === 0 && <p className="empty">Your cart is empty</p>}
      {items.map((item) => (
        <Row key={item.id}>
          <span>{item.name} × {item.qty}</span>
          <span>${item.price * item.qty}</span>
        </Row>
      ))}
      <Row strong>
        <span>Total</span>
        <span>${total}</span>
      </Row>
    </Box>
  )
}

export default memo(Summary)
