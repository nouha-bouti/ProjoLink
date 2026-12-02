"""
Services layer: how the gateway talks to the outside world.

    MqttService   Web/IoT service: the MQTT contract with the ProjoLink backend
                  (heartbeat, status, commands, provisioning, Last Will)
"""

from gateway.services.mqtt_service import MqttService

__all__ = ["MqttService"]
