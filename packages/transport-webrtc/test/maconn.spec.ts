/* eslint-disable @typescript-eslint/no-unused-expressions */

import { defaultLogger } from '@libp2p/logger'
import { multiaddr } from '@multiformats/multiaddr'
import { expect } from 'aegir/chai'
import { pEvent } from 'p-event'
import { stubObject } from 'sinon-ts'
import { toMultiaddrConnection } from '../src/rtcpeerconnection-to-conn.ts'
import { RTCPeerConnection } from '../src/webrtc/index.ts'
import type { CounterGroup } from '@libp2p/interface'

describe('Multiaddr Connection', () => {
  it('can open and close', async () => {
    const peerConnection = new RTCPeerConnection()
    peerConnection.createDataChannel('whatever', { negotiated: true, id: 91 })
    const remoteAddr = multiaddr('/ip4/1.2.3.4/udp/1234/webrtc/certhash/uEiAUqV7kzvM1wI5DYDc1RbcekYVmXli_Qprlw3IkiEg6tQ')
    const metrics = stubObject<CounterGroup>({
      increment: () => {},
      reset: () => {}
    })
    const maConn = toMultiaddrConnection({
      // @ts-expect-error https://github.com/murat-dogan/node-datachannel/pull/370
      peerConnection,
      remoteAddr,
      metrics,
      direction: 'outbound',
      log: defaultLogger().forComponent('libp2p:webrtc:connection')
    })

    expect(maConn.timeline.close).to.be.undefined

    await maConn.close()

    expect(maConn.timeline.close).to.not.be.undefined
    expect(metrics.increment.calledWith({ close: true })).to.be.true
  })

  it('closes when the remote closes its peer connection', async () => {
    const peerConnection = new RTCPeerConnection()
    const remotePeerConnection = new RTCPeerConnection()

    try {
      peerConnection.onicecandidate = ({ candidate }) => {
        if (candidate != null) {
          void remotePeerConnection.addIceCandidate(candidate)
        }
      }
      remotePeerConnection.onicecandidate = ({ candidate }) => {
        if (candidate != null) {
          void peerConnection.addIceCandidate(candidate)
        }
      }

      const channel = peerConnection.createDataChannel('whatever')
      const open = pEvent(channel, 'open')

      await peerConnection.setLocalDescription(await peerConnection.createOffer())
      await remotePeerConnection.setRemoteDescription(peerConnection.localDescription)
      await remotePeerConnection.setLocalDescription(await remotePeerConnection.createAnswer())
      await peerConnection.setRemoteDescription(remotePeerConnection.localDescription)
      await open

      const maConn = toMultiaddrConnection({
        // @ts-expect-error https://github.com/murat-dogan/node-datachannel/pull/370
        peerConnection,
        remoteAddr: multiaddr('/ip4/1.2.3.4/udp/1234/webrtc/certhash/uEiAUqV7kzvM1wI5DYDc1RbcekYVmXli_Qprlw3IkiEg6tQ'),
        metrics: stubObject<CounterGroup>({
          increment: () => {},
          reset: () => {}
        }),
        direction: 'outbound',
        log: defaultLogger().forComponent('libp2p:webrtc:connection')
      })

      remotePeerConnection.close()

      // the connection state stays connected for several seconds more, until
      // ICE gives up on the path
      await pEvent(maConn, 'close', {
        signal: AbortSignal.timeout(2_000)
      })

      expect(maConn.status).to.equal('closed')
    } finally {
      peerConnection.close()
      remotePeerConnection.close()
    }
  })
})
